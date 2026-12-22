import "server-only";
import {
  AppStoreServerAPIClient,
  Environment,
  SignedDataVerifier,
  Type,
  type JWSTransactionDecodedPayload,
} from "@apple/app-store-server-library";
import { createRemoteJWKSet, jwtVerify } from "jose";
import { playPublisherToken } from "@/lib/mobile/google-identity";
import { z } from "zod";

export const app = "ai.areun.mobile";
export const skus = [
  "crown.1000.v1",
  "crown.5000.v1",
  "crown.10000.v1",
  "crown.30000.v1",
  "crown.50000.v1",
  "memory.30d.v1",
] as const;
const memory = skus[5];
const validSku = z.enum(skus);
const price = z.int().positive().max(999_999_999);
const purchaseOptions = z.record(validSku, z.string().regex(/^[a-z0-9-]{1,63}$/));
const catalog = z.strictObject({
  version: z.int().positive(),
  prices: z.record(validSku, price),
  sharedBalanceApproved: z.literal(true),
  creatorPayments: z.literal("web-only"),
  // 판매 지역과 승인한 구매 자격이 명시되기 전에는 결제창을 열지 않는다.
  purchaseEligibility: z.literal("verified-adult"),
  purchaseOptions: purchaseOptions.optional(),
});
export function storeCatalog(store: "apple" | "play") {
  const value = catalog.safeParse(
    JSON.parse(process.env[store === "apple" ? "MOBILE_APPLE_CATALOG" : "MOBILE_PLAY_CATALOG"] ?? "null"),
  );
  if (!value.success || (store === "play" && !value.data.purchaseOptions)) throw Error("store_disabled");
  return value.data;
}
export type StoreCheck = {
  externalId: string;
  binding: string;
  sku: (typeof skus)[number];
  won: number;
  refunded: number;
  purchasedAt: Date;
  complete: boolean;
};
function invalid(): never {
  throw Error("store_proof");
}

const appleCredentials = z.object({
  appAppleId: z.int().positive(),
  keyId: z.string().regex(/^[A-Z0-9]{10}$/),
  issuerId: z.uuid(),
  signingKey: z.string().startsWith("-----BEGIN PRIVATE KEY-----"),
  rootCertificates: z.array(z.base64().min(500)).min(1),
});
export function appleApi(sandbox: boolean) {
  const env = sandbox ? Environment.SANDBOX : Environment.PRODUCTION;
  const c = appleCredentials.parse(JSON.parse(process.env.MOBILE_APPLE_SERVER ?? "null"));
  const verifier = new SignedDataVerifier(
    c.rootCertificates.map((x) => Buffer.from(x, "base64")),
    true,
    env,
    app,
    c.appAppleId,
  );
  const api = new AppStoreServerAPIClient(c.signingKey, c.keyId, c.issuerId, app, env);
  return { verifier, api, appAppleId: c.appAppleId };
}

// 검증한 기기 거래의 원거래를 서버에서 다시 조회한 뒤 최신 서명 거래로만 권리를 계산한다.
export function appleTransaction(row: JWSTransactionDecodedPayload, id: string, sandbox: boolean): StoreCheck {
  const sku = validSku.parse(row.productId);
  if (
    row.bundleId !== app ||
    row.transactionId !== id ||
    !/^\d{1,32}$/.test(id) ||
    row.environment !== (sandbox ? Environment.SANDBOX : Environment.PRODUCTION) ||
    row.type !== (sku === memory ? Type.NON_RENEWING_SUBSCRIPTION : Type.CONSUMABLE) ||
    row.quantity !== 1 ||
    row.inAppOwnershipType !== "PURCHASED" ||
    row.storefront !== "KOR" ||
    row.currency !== "KRW" ||
    !row.purchaseDate ||
    !row.price ||
    !Number.isSafeInteger(row.price) ||
    row.price % 1000 !== 0 ||
    row.offerType !== undefined
  )
    invalid();
  const won = price.parse(row.price / 1000);
  let refunded = 0;
  if (row.revocationDate !== undefined || row.revocationPercentage !== undefined || row.revocationType !== undefined) {
    if (!row.revocationDate || !["REFUND_FULL", "REFUND_PRORATED"].includes(row.revocationType ?? "")) invalid();
    const rate = row.revocationPercentage ?? (row.revocationType === "REFUND_FULL" ? 100_000 : 0);
    if (
      !Number.isSafeInteger(rate) ||
      rate <= 0 ||
      rate > 100_000 ||
      (row.revocationType === "REFUND_FULL") !== (rate === 100_000)
    )
      invalid();
    refunded = price.parse((won * rate) / 100_000);
  }
  return {
    sku,
    won,
    refunded,
    purchasedAt: new Date(row.purchaseDate),
    binding: z.uuid().parse(row.appAccountToken).toLowerCase(),
    externalId: id,
    complete: false,
  };
}
export async function checkApple(proof: string, sandbox: boolean) {
  const { api, verifier } = appleApi(sandbox);
  const device = await verifier.verifyAndDecodeTransaction(proof);
  const id = z
    .string()
    .regex(/^\d{1,32}$/)
    .parse(device.transactionId);
  const result = await api.getTransactionInfo(id);
  if (!result.signedTransactionInfo) invalid();
  const remote = await verifier.verifyAndDecodeTransaction(result.signedTransactionInfo);
  if (
    device.productId !== remote.productId ||
    device.appAccountToken?.toLowerCase() !== remote.appAccountToken?.toLowerCase() ||
    device.originalTransactionId !== remote.originalTransactionId
  )
    invalid();
  return appleTransaction(remote, id, sandbox);
}

const publisher = "https://androidpublisher.googleapis.com/androidpublisher/v3/applications/" + app;
export const playToken = z.string().regex(/^[\w.~+=:-]{10,4096}$/);
// 공개 전 상품 화면에서는 주문 내역을 읽지 않는다. 구매·환불 검증에는 매번 해당 구매 API를 쓴다.
export async function checkPlayPublisher() {
  const accessToken = await playPublisherToken();
  const res = await fetch(publisher + "/oneTimeProducts?pageSize=100", {
    method: "GET", redirect: "error", cache: "no-store", signal: AbortSignal.timeout(10000),
    headers: { authorization: "Bearer " + accessToken },
  });
  if (!res.ok) {
    await res.body?.cancel();
    throw Error("store_provider");
  }
  const listing = playListing.safeParse(await res.json());
  if (!listing.success) throw Error("store_provider");
  const config = storeCatalog("play");
  const seen = new Set<string>();
  for (const entry of listing.data.oneTimeProducts) {
    const sku = entry.productId;
    const [option] = entry.purchaseOptions;
    const regions = option.regionalPricingAndAvailabilityConfigs.filter(r => r.availability === "AVAILABLE");
    if (
      seen.has(sku) || option.purchaseOptionId !== config.purchaseOptions?.[sku] ||
      regions.length !== 1 || regions[0].regionCode !== "KR" || regions[0].price !== config.prices[sku] ||
      (sku === memory ? !option.rentOption || !!option.buyOption : !option.buyOption || !!option.rentOption)
    ) throw Error("store_provider");
    seen.add(sku);
  }
}

export async function playApi() {
  const accessToken = await playPublisherToken();
  async function request(path: string, post = false) {
    const res = await fetch(publisher + path, {
      method: post ? "POST" : "GET",
      redirect: "error",
      cache: "no-store",
      signal: AbortSignal.timeout(10000),
      headers: { authorization: "Bearer " + accessToken, ...(post ? { "content-type": "application/json" } : {}) },
      body: post && path.endsWith(":acknowledge") ? "{}" : undefined,
    });
    if (!res.ok) throw Error("store_provider");
    if (!post) return res.json() as Promise<unknown>;
  }
  return {
    async voided(start: number, end: number, token?: string) {
      const query = new URLSearchParams({
        startTime: String(start),
        endTime: String(end),
        includeQuantityBasedPartialRefund: "true",
        ...(token ? { token } : {}),
      });
      return z
        .object({
          voidedPurchases: z
            .array(z.object({ purchaseToken: playToken, voidedTimeMillis: z.string().regex(/^\d+$/) }))
            .optional(),
          tokenPagination: z.object({ nextPageToken: z.string().min(1).optional() }).optional(),
        })
        .parse(await request("/purchases/voidedpurchases?" + query));
    },
    async sandbox(token: string) {
      const row = z
        .object({ testPurchaseContext: z.object({}).optional() })
        .parse(await request("/purchases/productsv2/tokens/" + encodeURIComponent(playToken.parse(token))));
      return !!row.testPurchaseContext;
    },
    async check(token: string, sandbox: boolean) {
      const purchase = productPurchase.parse(
        await request("/purchases/productsv2/tokens/" + encodeURIComponent(playToken.parse(token))),
      );
      if (!!purchase.testPurchaseContext !== sandbox) invalid();
      if (purchase.purchaseStateContext.purchaseState === "PENDING") throw Error("store_pending");
      const id = z
        .string()
        .regex(/^GPA\.[\d-]+$/)
        .parse(purchase.orderId);
      return playTransaction(purchase, await request("/orders/" + encodeURIComponent(id)), token, sandbox);
    },
    async complete(sku: string, token: string) {
      const action = validSku.parse(sku) === memory ? "acknowledge" : "consume";
      await request(
        "/purchases/products/" + sku + "/tokens/" + encodeURIComponent(playToken.parse(token)) + ":" + action,
        true,
      );
    },
  };
}
const money = z
  .object({ currencyCode: z.literal("KRW"), units: z.string().regex(/^[1-9]\d{0,8}$/), nanos: z.literal(0).optional() })
  .transform((v) => Number(v.units));
// 첫 출시 가격표는 활성 단건 구매 다섯 종과 30일 대여 한 종으로 한정한다.
const playListing = z.object({
  nextPageToken: z.literal("").optional(),
  oneTimeProducts: z.array(z.object({
    packageName: z.literal(app),
    productId: validSku,
    purchaseOptions: z.array(z.object({
      state: z.literal("ACTIVE"),
      purchaseOptionId: z.string().min(1),
      buyOption: z.object({ multiQuantityEnabled: z.literal(false).optional() }).optional(),
      rentOption: z.object({ rentalPeriod: z.literal("P30D"), expirationPeriod: z.never().optional() }).optional(),
      newRegionsConfig: z.object({ availability: z.literal("NO_LONGER_AVAILABLE") }).optional(),
      regionalPricingAndAvailabilityConfigs: z.array(z.discriminatedUnion("availability", [
        z.object({ regionCode: z.literal("KR"), availability: z.literal("AVAILABLE"), price: money }),
        z.object({ regionCode: z.string(), availability: z.literal("NO_LONGER_AVAILABLE") }),
      ])),
    })).length(1),
  })).length(skus.length),
});
const option = z.object({ quantity: z.literal(1), purchaseOptionId: z.string().min(1), offerId: z.never().optional() });
const productPurchase = z.object({
  regionCode: z.literal("KR"),
  orderId: z.string().optional(),
  obfuscatedExternalAccountId: z.string().regex(/^[a-f0-9]{64}$/),
  purchaseStateContext: z.object({ purchaseState: z.enum(["PURCHASED", "CANCELLED", "PENDING"]) }),
  purchaseCompletionTime: z.iso.datetime({ offset: true }).optional(),
  testPurchaseContext: z.object({}).optional(),
  acknowledgementState: z.enum(["ACKNOWLEDGEMENT_STATE_ACKNOWLEDGED", "ACKNOWLEDGEMENT_STATE_PENDING"]),
  productLineItem: z
    .array(
      z.object({
        productId: validSku,
        productOfferDetails: option.extend({
          rentOfferDetails: z.object({}).optional(),
          preorderOfferDetails: z.never().optional(),
          consumptionState: z.string().optional(),
        }),
      }),
    )
    .length(1),
});
const refund = z.object({ refundDetails: z.object({ total: money }) });
const playOrder = z.object({
  orderId: z.string().min(1),
  purchaseToken: playToken,
  total: money,
  state: z.enum(["PROCESSED", "REFUNDED", "PARTIALLY_REFUNDED"]),
  lineItems: z
    .array(
      z.object({
        productId: validSku,
        oneTimePurchaseDetails: option.extend({
          rentalDetails: z.object({}).optional(),
          preorderDetails: z.never().optional(),
        }),
      }),
    )
    .length(1),
  orderHistory: z.object({
    refundEvent: refund.optional(),
    partialRefundEvents: z.array(refund.extend({ state: z.literal("PROCESSED_SUCCESSFULLY") })).optional(),
    cancellationEvent: z.never().optional(),
  }),
});
// 판매 설정을 전환하거나 신규 판매를 중지해도 기존 주문의 복구·환불에는 동결된 옵션 대조가 필요하다.
function playOptions() {
  return z.object({ purchaseOptions }).parse(JSON.parse(process.env.MOBILE_PLAY_CATALOG ?? "null")).purchaseOptions;
}

export function playTransaction(raw: unknown, details: unknown, token: string, sandbox: boolean): StoreCheck {
  const p = productPurchase.parse(raw);
  const order = playOrder.parse(details);
  const { productId: sku, productOfferDetails: offer } = p.productLineItem[0];
  const line = order.lineItems[0];
  if (
    !!p.testPurchaseContext !== sandbox ||
    !p.purchaseCompletionTime ||
    order.orderId !== p.orderId ||
    order.purchaseToken !== token ||
    sku !== line.productId ||
    offer.purchaseOptionId !== line.oneTimePurchaseDetails.purchaseOptionId ||
    offer.purchaseOptionId !== playOptions()[sku] ||
    (sku === memory) !== !!offer.rentOfferDetails ||
    (sku === memory) !== !!line.oneTimePurchaseDetails.rentalDetails ||
    (p.purchaseStateContext.purchaseState !== "PURCHASED" &&
      !(p.purchaseStateContext.purchaseState === "CANCELLED" && order.state === "REFUNDED"))
  )
    invalid();
  const history = order.orderHistory;
  const refunded =
    (history.refundEvent?.refundDetails.total ?? 0) +
    (history.partialRefundEvents ?? []).reduce((n, r) => n + r.refundDetails.total, 0);
  if (
    refunded > order.total ||
    (order.state === "REFUNDED") !== (refunded === order.total) ||
    (order.state === "PROCESSED") !== (refunded === 0) ||
    !!history.refundEvent !== (order.state === "REFUNDED")
  )
    invalid();
  if (
    sku !== memory &&
    !["CONSUMPTION_STATE_CONSUMED", "CONSUMPTION_STATE_YET_TO_BE_CONSUMED"].includes(offer.consumptionState ?? "")
  )
    invalid();
  return {
    sku,
    purchasedAt: new Date(p.purchaseCompletionTime),
    externalId: token,
    binding: p.obfuscatedExternalAccountId,
    won: order.total,
    refunded,
    complete:
      sku === memory
        ? p.acknowledgementState === "ACKNOWLEDGEMENT_STATE_ACKNOWLEDGED"
        : offer.consumptionState === "CONSUMPTION_STATE_CONSUMED",
  };
}

const jwks = createRemoteJWKSet(new URL("https://www.googleapis.com/oauth2/v3/certs"));
export async function verifyPlayPush(request: Request, host: string) {
  const header = request.headers.get("authorization") ?? "";
  const email = z.email().parse(process.env.MOBILE_PLAY_PUSH_EMAIL);
  if (!header.startsWith("Bearer ")) invalid();
  const { payload } = await jwtVerify(header.slice(7), jwks, {
    algorithms: ["RS256"],
    issuer: ["https://accounts.google.com", "accounts.google.com"],
    audience: "https://" + host + "/api/store/play/rtdn",
    requiredClaims: ["exp", "iat", "sub"],
    maxTokenAge: "1h",
  });
  if (payload.email !== email || payload.email_verified !== true) invalid();
}
