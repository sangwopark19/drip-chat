"use server";

import { refresh } from "next/cache";
import { headers } from "next/headers";
import { z } from "zod";
import { db } from "@/db";
import { checkoutSchema, checkoutSlot, validateRoomOrder } from "@/lib/chat/room-wallet";
import { autoRecharges } from "@/db/schema";
import { fail, ok, type ActionResult } from "@/lib/actions/result";
import { getActiveBillingCard, removeBillingCards, startBillingCardRegistration } from "@/lib/billing-cards";
import { FirstPayError, requestFirstPayWindow, type FirstPayWindow } from "@/lib/firstpay";
import { isSuspended } from "@/lib/moderation";
import { PAY_METHOD_LABEL, PAY_METHODS, type PayGateway } from "@/lib/pay-methods";
import { selectPayment } from "@/lib/pay-routing";
import { findPassProduct } from "@/lib/passes";
import {
  createOrder,
  failOrder,
  findChargeProduct,
  paymentProvider,
  paymentProviderFor,
  PaymentError,
  payMock,
  type OrderKind,
} from "@/lib/payments";
import { getBalance } from "@/lib/points";
import { HISTORY_FILTERS, listPointHistory } from "@/lib/queries/wallet";
import { rateLimit } from "@/lib/rate-limit";
import { abandonTossOrder } from "@/lib/toss-approval";
import { tossCheckout, type TossCheckout } from "@/lib/toss-checkout";
import type { Buyer } from "@/lib/toss-review";
import { getCurrentUser } from "@/lib/session";
import { AUTO_RECHARGE_THRESHOLDS } from "@/components/store/auto-recharge-options";

/*
 * 상점 결제 액션. 금액·상품명은 항상 서버의 상품 정의(createOrder)로 정한다.
 * 웹 단건은 상점과 대화방 중 정확히 한 쪽의 확인 정보를 요구한다. 이용권은 상품 ID만 보낸다.
 */

const productSchema = z.object({
  kind: z.enum(["charge", "pass"]),
  productId: z.string().min(1).max(64),
  room: checkoutSchema.optional(),
  store: z.object({ revision: z.string().length(43), agreed: z.literal(true) }).optional(),
  /** 고른 결제수단. 어느 결제사로 받을지는 서버가 다시 정한다 */
  method: z.enum(PAY_METHODS).optional(),
  /** 확인 창에서 충전 2배 혜택을 '이번 결제에 쓰기'로 골랐을 때만 참. 고르지 않았으면 쓰지 않는다 */
  useGift: z.boolean().optional(),
}).refine(({ kind, room, store }) => kind === "charge" ? Boolean(room) !== Boolean(store) : !room && !store);
type ProductRequest = z.infer<typeof productSchema>;

function productExists(kind: OrderKind, productId: string) {
  return kind === "charge" ? Boolean(findChargeProduct(productId)) : Boolean(findPassProduct(productId));
}

async function buyer() {
  const current = await getCurrentUser();
  if (!current) return { error: "로그인이 필요합니다" } as const;
  if (isSuspended(current)) return { error: "이용이 제한된 계정은 결제할 수 없어요" } as const;
  if (!(await rateLimit(`checkout:${current.id}`, 20, 600))) return { error: "결제 요청이 너무 많아요. 잠시 후 다시 시도해 주세요" } as const;
  return { current } as const;
}

/** 모의 결제: 결제 없이 바로 지급한다 (개발·테스트 환경 전용). */
export async function purchaseMock(input: ProductRequest): Promise<
  ActionResult<{ orderName: string; kind: OrderKind; balance: number }>
> {
  const parsed = productSchema.safeParse(input);
  if (!parsed.success || !productExists(parsed.data.kind, parsed.data.productId)) return fail("상품과 결제 조건을 다시 확인해 주세요.");
  if (paymentProvider() !== "mock") return fail("모의 결제를 쓸 수 없는 환경이에요");
  const auth = await buyer();
  if (!auth.current) return fail(auth.error);

  try {
    const { room, kind, productId, useGift } = parsed.data;
    const order = await payMock(auth.current, kind, productId, {
      room: room && await validateRoomOrder(auth.current, room, kind, productId, useGift), storeRevision: parsed.data.store?.revision, useGift,
    });
    if (order.status !== "paid") return fail("결제를 완료하지 못했어요");
    const balance = await getBalance(auth.current.id);
    refresh();
    return ok({ orderName: order.orderName, kind: parsed.data.kind, balance });
  } catch (err) {
    if (err instanceof PaymentError) return fail(err.message);
    console.error("[store:mock]", parsed.data.room ? (err instanceof Error ? err.name : "unknown") : err);
    return fail("결제를 처리하지 못했어요. 잠시 후 다시 시도해 주세요");
  }
}

/** 토스 심사 계정의 테스트 결제: 주문을 먼저 저장하고 결제창에 넘길 값을 돌려준다. 승인은 successUrl에서 서버가 한다. */
export async function startTossCheckout(input: ProductRequest): Promise<ActionResult<TossCheckout>> {
  const parsed = productSchema.safeParse(input);
  if (!parsed.success || !productExists(parsed.data.kind, parsed.data.productId)) return fail("상품과 결제 조건을 다시 확인해 주세요.");
  const auth = await buyer();
  if (!auth.current) return fail(auth.error);

  if (paymentProviderFor(auth.current) !== "toss") return fail("지금은 토스 결제를 이용할 수 없어요");
  try {
    if (parsed.data.room) return fail("토스 테스트 결제는 상점에서 이용해 주세요.");
    const order = await createOrder(auth.current, parsed.data.kind, parsed.data.productId, "toss", {
      storeRevision: parsed.data.store?.revision, useGift: parsed.data.useGift,
    });
    const checkout = tossCheckout(order, auth.current.id);
    return checkout ? ok(checkout) : fail("지금은 토스 결제를 이용할 수 없어요");
  } catch (err) {
    if (err instanceof PaymentError) return fail(err.message);
    console.error("[store:toss]", err);
    return fail("주문을 만들지 못했어요. 잠시 후 다시 시도해 주세요");
  }
}

/** 결제창을 닫거나 결제창 호출에 실패한 주문을 실패로 표시한다. */
export async function abandonTossCheckout(input: { orderId: string; code?: string; message?: string }): Promise<ActionResult> {
  const current = await getCurrentUser();
  if (!current) return fail("로그인이 필요합니다");
  const orderId = z.string().regex(/^ord_[A-Za-z0-9_-]{6,60}$/).safeParse(input.orderId);
  if (!orderId.success) return fail("주문을 찾을 수 없습니다");
  const reason = [input.code, input.message].filter(Boolean).join(": ").slice(0, 300) || "결제 취소";
  await abandonTossOrder(current, orderId.data, reason);
  return ok(undefined);
}

/** 브라우저가 이동할 결제 주소. slot은 대화방에서 시작한 주문의 초안 보관 자리 */
export type Checkout = { gateway: PayGateway; slot?: string; orderId: string; pcUrl: string; mobileUrl: string };

/** 결제창·카드 등록 창이 결과를 보낼 주소. 서버 액션은 Next가 Origin과 Host가 같은지 확인하므로 요청 Origin을 쓴다 */
async function firstPayReturnUrl(path = "/api/payments/firstpay/return") {
  const h = await headers();
  const host = h.get("x-forwarded-host") ?? h.get("host");
  const origin = h.get("origin") ?? (host ? `${h.get("x-forwarded-proto") ?? "https"}://${host}` : process.env.BETTER_AUTH_URL);
  if (!origin) throw new PaymentError("결제 주소를 만들지 못했어요");
  return new URL(path, origin).toString();
}

/**
 * 웹 단건 결제 시작: 고른 결제수단을 받을 결제사를 서버에서 정하고, 주문을 먼저 저장한 뒤 브라우저가 이동할 주소를 돌려준다.
 * - 퍼스트페이: 결제창 URL. 인증이 끝나면 결제창이 /api/payments/firstpay/return 으로 결과를 보내 서버가 승인한다.
 * - 토스페이먼츠: 우리 결제창 여는 화면(/store/payment/checkout). 대화방에 외부 스크립트를 싣지 않으려고 화면을 나눴다.
 *   인증이 끝나면 /api/payments/toss/return 에서 서버가 승인한다.
 */
export async function startCheckout(input: ProductRequest): Promise<ActionResult<Checkout>> {
  const parsed = productSchema.safeParse(input);
  if (!parsed.success) return fail("상품과 결제 조건을 다시 확인해 주세요.");
  const { room, kind, productId, store, useGift, method = "card" } = parsed.data;
  const product = kind === "charge" ? findChargeProduct(productId) : findPassProduct(productId);
  if (!product) return fail("상품과 결제 조건을 다시 확인해 주세요.");
  const auth = await buyer();
  if (!auth.current) return fail(auth.error);
  const { current } = auth;
  const provider = paymentProviderFor(current);
  if (provider !== "firstpay" && provider !== "toss") return fail("지금은 결제를 이용할 수 없어요");
  if (provider === "toss" && room) return fail("토스 테스트 결제는 상점에서 이용해 주세요.");

  let orderId: string | null = null;
  try {
    const pay = await selectPayment(current, method, kind, product.price);
    // 기본 카드 경로는 지금까지와 같은 주문으로 남긴다.
    const basic = pay.method === "card" && pay.gateway === provider;
    const order = await createOrder(current, kind, productId, provider, {
      room: room && await validateRoomOrder(current, room, kind, productId, useGift),
      storeRevision: store?.revision,
      useGift,
      pay: basic ? undefined : pay,
    });
    const slot = room ? checkoutSlot(order) : undefined;
    if (pay.gateway === "toss") {
      const url = "/store/payment/checkout?orderId=" + encodeURIComponent(order.id);
      return ok({ gateway: pay.gateway, orderId: order.id, slot, pcUrl: url, mobileUrl: url });
    }
    orderId = order.id;
    const urls = await requestFirstPayWindow({
      orderId: order.id,
      createdAt: order.createdAt,
      orderName: order.orderName,
      amount: order.amount,
      returnUrl: await firstPayReturnUrl(),
      custName: current.name,
      email: current.email,
      easy: pay.method === "card" ? null : pay.method,
    });
    return ok({ gateway: pay.gateway, orderId: order.id, slot, ...urls });
  } catch (err) {
    if (orderId) await failOrder(orderId, current.id, err instanceof Error ? err.message : "결제창 호출 실패", "firstpay");
    // 계약·점검 문제로 간편결제 창만 열리지 않는 때가 있어 카드로 이어 갈 수 있게 안내한다.
    if (orderId && method !== "card" && err instanceof FirstPayError) {
      return fail(`지금은 ${PAY_METHOD_LABEL[method]} 결제창을 열 수 없어요. 다른 결제수단으로 결제해 주세요.`);
    }
    if (err instanceof PaymentError || err instanceof FirstPayError) return fail(err.message);
    console.error("[store:checkout]", room ? (err instanceof Error ? err.name : "unknown") : err);
    return fail("결제창을 열지 못했어요. 잠시 후 다시 시도해 주세요");
  }
}

/** 결제수단을 고르지 않는 결제 버튼이 쓰는 카드 결제 */
export async function startFirstPayCheckout(input: ProductRequest): Promise<ActionResult<Checkout>> {
  return startCheckout({ ...input, method: "card" });
}

// ── 자동 충전 ─────────────────────────────────────────────────────────

const autoRechargeSchema = z.object({
  enabled: z.boolean(),
  threshold: z.number().int().refine((v) => (AUTO_RECHARGE_THRESHOLDS as readonly number[]).includes(v), "기준 잔액을 다시 골라 주세요"),
  productId: z.string().refine((id) => Boolean(findChargeProduct(id)), "충전 상품을 다시 골라 주세요"),
});

/** 자동 충전을 쓸 수 있는 결제사: 퍼스트페이(등록 카드 정기결제)와 모의 결제 */
function autoRechargeProvider(user: Buyer) {
  const provider = paymentProviderFor(user);
  return provider === "firstpay" || provider === "mock" ? provider : null;
}

export async function saveAutoRecharge(input: { enabled: boolean; threshold: number; productId: string }): Promise<ActionResult> {
  const current = await getCurrentUser();
  if (!current) return fail("로그인이 필요합니다");
  const provider = autoRechargeProvider(current);
  if (!provider) return fail("지금은 자동 충전을 이용할 수 없어요");
  const parsed = autoRechargeSchema.safeParse(input);
  if (!parsed.success) return fail(parsed.error.issues[0]?.message ?? "설정을 확인해 주세요");
  if (parsed.data.enabled && provider === "firstpay" && !(await getActiveBillingCard(current.id))) {
    return fail("자동 충전에 쓸 카드를 먼저 등록해 주세요");
  }

  const values = { ...parsed.data, ...(parsed.data.enabled ? { failCount: 0 } : {}) };
  await db
    .insert(autoRecharges)
    .values({ userId: current.id, ...values })
    .onConflictDoUpdate({ target: autoRecharges.userId, set: values });
  refresh();
  return ok(undefined);
}

/**
 * 자동 충전 카드 등록(퍼스트페이 정기결제 빌키): 자동결제 동의를 확인하고 카드 등록 창 URL을 돌려준다. 브라우저가 그 주소로 이동하고,
 * 등록이 끝나면 창이 /api/payments/firstpay/billing/return 으로 빌키를 보낸다.
 */
export async function registerBillingCard(input: { agreed: boolean }): Promise<ActionResult<FirstPayWindow>> {
  if (input.agreed !== true) return fail("자동결제(정기결제) 이용에 동의해 주세요");
  const auth = await buyer();
  if (!auth.current) return fail(auth.error);
  if (paymentProviderFor(auth.current) !== "firstpay") return fail("지금은 카드를 등록할 수 없어요");
  try {
    const returnUrl = await firstPayReturnUrl("/api/payments/firstpay/billing/return");
    return ok(await startBillingCardRegistration(auth.current, returnUrl));
  } catch (err) {
    if (err instanceof PaymentError || err instanceof FirstPayError) return fail(err.message);
    console.error("[store:billing-card]", err);
    return fail("카드 등록 창을 열지 못했어요. 잠시 후 다시 시도해 주세요");
  }
}

/** 자동 충전 카드 삭제: 바로 결제에 쓰지 않게 하고(자동 충전도 끈다) 결제사에서 빌키를 지운다 */
export async function deleteBillingCard(): Promise<ActionResult> {
  const current = await getCurrentUser();
  if (!current) return fail("로그인이 필요합니다");
  if (!(await rateLimit(`billing-card:${current.id}`, 10, 600))) return fail("요청이 너무 잦아요. 잠시 후 다시 시도해 주세요");
  try {
    await removeBillingCards(current.id);
  } catch (err) {
    console.error("[store:billing-card-delete]", err);
    return fail("카드를 삭제하지 못했어요. 잠시 후 다시 시도해 주세요");
  }
  refresh();
  return ok(undefined);
}

// ── 이용 내역 ─────────────────────────────────────────────────────────

const historySchema = z.object({
  filter: z.enum(HISTORY_FILTERS),
  cursor: z.object({ createdAt: z.iso.datetime({ offset: true }), id: z.uuid() }),
});

/** 드립 내역 더 보기 */
export async function loadPointHistory(input: { filter: string; cursor: { createdAt: string; id: string } }) {
  const current = await getCurrentUser();
  if (!current) return fail("로그인이 필요합니다");
  const parsed = historySchema.safeParse(input);
  if (!parsed.success) return fail("내역을 불러오지 못했어요");
  const page = await listPointHistory(current.id, parsed.data);
  return ok(page);
}
