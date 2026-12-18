import "server-only";
import { SignJWT, generateKeyPair, jwtVerify } from "jose";
import type { storeOrders } from "@/db/mobile-commerce";
import type { Purchase } from "./orders";

const issuer = "areun-local-store-test";
const audience = "ai.areun.mobile.dev";
const header = { alg: "ES256", typ: "areun-dev-store+jwt", kid: "local-fixture-v1" };
let localPair: ReturnType<typeof generateKeyPair> | undefined;
const keys = () => (localPair ??= generateKeyPair("ES256"));

// 서명 키는 개발 서버 프로세스 안에서만 생성한다. 실제 Apple·Google 증명은 받지 않는다.
export function fixtureFacts(order: typeof storeOrders.$inferSelect, pending = false): Purchase {
  if (order.realm !== "dev" || order.app !== audience || (order.store !== "apple" && order.store !== "play")) {
    throw Error("store_disabled");
  }
  return {
    store: order.store,
    realm: "dev",
    app: order.app,
    binding: order.binding,
    sku: order.sku,
    won: order.won,
    currency: "KRW",
    country: "KR",
    quantity: 1,
    externalId: order.orderId,
    purchasedAt: order.createdAt,
    status: pending ? "pending" : "purchased",
    refunded: 0,
    revision: pending ? 1 : 2,
    eventId: order.orderId + (pending ? ":pending" : ":paid"),
  };
}

export async function signFixture(orderId: string, purchase: Purchase, now = new Date()) {
  const issued = Math.floor(+now / 1000);
  return new SignJWT({ purchase })
    .setProtectedHeader(header)
    .setIssuer(issuer)
    .setAudience(audience)
    .setSubject(orderId)
    .setIssuedAt(issued)
    .setExpirationTime(issued + 120)
    .sign((await keys()).privateKey);
}

export async function verifyFixture(orderId: string, proof: string) {
  try {
    if (proof.length > 4096) throw Error();
    const result = await jwtVerify(proof, (await keys()).publicKey, {
      algorithms: [header.alg],
      typ: header.typ,
      issuer,
      audience,
      subject: orderId,
      maxTokenAge: 120,
      requiredClaims: ["exp", "iat", "purchase"],
    });
    const actual = result.protectedHeader;
    if (actual.kid !== header.kid || Object.keys(actual).length !== 3) throw Error();
    const facts = result.payload.purchase;
    if (!facts || typeof facts !== "object" || !("purchasedAt" in facts) || typeof facts.purchasedAt !== "string")
      throw Error();
    // 필드 검사·주문/금액 대조는 공통 지급 경로에서 한다.
    return { ...facts, purchasedAt: new Date(facts.purchasedAt) };
  } catch {
    throw Error("store_proof");
  }
}
