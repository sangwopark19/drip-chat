import "server-only";
import { and, eq, inArray, isNotNull, isNull, lt } from "drizzle-orm";
import { nanoid } from "nanoid";
import { db } from "@/db";
import { autoRecharges, orders, type Order } from "@/db/schema";
import { CHARGE_PRODUCTS, MOCK_PAYMENTS_ENABLED, POINT_NAME } from "@/lib/config";
import { approveFirstPay, cancelFirstPay, firstPayConfig } from "@/lib/firstpay";
import { notify } from "@/lib/notifications";
import { findPassProduct, grantPass } from "@/lib/passes";
import { grantPoints } from "@/lib/points";

/*
 * 결제 주문. 결제사는 환경 변수로 고른다.
 * - firstpay: FIRSTPAY_MX_ID + FIRSTPAY_PASS_KEY 가 있으면 한국결제네트웍스(KPN) 퍼스트페이 결제창 (lib/firstpay.ts)
 *   FIRSTPAY_ENV=product가 아니면 개발계(가상 승인)라, 운영 빌드에서는 관리자와 FIRSTPAY_TEST_EMAILS 계정만 결제할 수 있다.
 * - toss: NEXT_PUBLIC_TOSS_CLIENT_KEY + TOSS_SECRET_KEY 가 있으면 토스페이먼츠 결제창(v2)
 *   https://docs.tosspayments.com/guides/v2/payment-window/integration
 * - mock: 개발 환경(또는 ENABLE_MOCK_PAYMENTS=true)에서 결제 없이 바로 지급
 * 금액은 항상 서버의 상품 정의로 정하고, 승인 시 주문 금액과 대조한다.
 */

export type PaymentProvider = "firstpay" | "toss" | "mock" | "none";
export type OrderKind = "charge" | "pass";

/** 매출로 세지 않는 주문의 결제사 값: 모의 결제, 퍼스트페이 개발계(가상 승인) */
export const TEST_ORDER_PROVIDERS = ["mock", "firstpay_test"] as const;

export function paymentProvider(): PaymentProvider {
  if (firstPayConfig()) return "firstpay";
  if (process.env.NEXT_PUBLIC_TOSS_CLIENT_KEY && process.env.TOSS_SECRET_KEY) return "toss";
  if (MOCK_PAYMENTS_ENABLED) return "mock";
  return "none";
}

/** 퍼스트페이 개발계(가상 승인)를 쓰는 중인지. 실제로 청구되지 않는다 */
export function firstPayTestMode() {
  const cfg = firstPayConfig();
  return Boolean(cfg && !cfg.live);
}

function firstPayTesters() {
  return new Set(
    (process.env.FIRSTPAY_TEST_EMAILS ?? "")
      .split(",")
      .map((v) => v.trim().toLowerCase())
      .filter(Boolean),
  );
}

/**
 * 이 사용자가 쓸 수 있는 결제사. 운영 빌드에서 퍼스트페이 개발계는 결제 없이 재화를 받을 수 있어,
 * 실 MID 발급 전 심사·검수용으로 관리자와 FIRSTPAY_TEST_EMAILS 계정에만 연다. 나머지는 결제 준비 중으로 본다.
 */
export function paymentProviderFor(user: { email: string; role: string } | null): PaymentProvider {
  const provider = paymentProvider();
  if (provider !== "firstpay" || !firstPayTestMode() || process.env.NODE_ENV !== "production") return provider;
  if (user && (user.role === "admin" || firstPayTesters().has(user.email.toLowerCase()))) return provider;
  return "none";
}

/** 주문에 남기는 결제사 값. 퍼스트페이 개발계 주문은 매출에서 빼도록 따로 적는다 */
function orderProviderValue(provider: Exclude<PaymentProvider, "none">) {
  return provider === "firstpay" && firstPayTestMode() ? "firstpay_test" : provider;
}

const FIRSTPAY_ORDER_PROVIDERS = new Set(["firstpay", "firstpay_test"]);

/**
 * 승인을 맡은 요청(인증 거래번호로 주문을 선점)이 이 시간 안에 끝나지 않으면 함수 시간 초과·중단으로 멈춘 것으로 본다.
 * returnUrl 라우트의 maxDuration(90초)보다 넉넉하게 잡는다.
 */
const FIRSTPAY_STALE_CLAIM_MS = 5 * 60_000;

export function findChargeProduct(id: string) {
  return CHARGE_PRODUCTS.find((p) => p.id === id);
}

function describe(kind: OrderKind, productId: string) {
  if (kind === "charge") {
    const p = findChargeProduct(productId);
    if (!p) return null;
    const name = `${POINT_NAME} ${p.amount.toLocaleString()}${p.bonus ? ` (+${p.bonus.toLocaleString()})` : ""}`;
    return { name, price: p.price };
  }
  const p = findPassProduct(productId);
  return p ? { name: p.name, price: p.price } : null;
}

export class PaymentError extends Error {}

export async function createOrder(userId: string, kind: OrderKind, productId: string, opts: { auto?: boolean } = {}) {
  const provider = paymentProvider();
  if (provider === "none") throw new PaymentError("현재 결제를 이용할 수 없어요");
  const info = describe(kind, productId);
  if (!info) throw new PaymentError("존재하지 않는 상품입니다");
  const [order] = await db
    .insert(orders)
    .values({
      id: `ord_${nanoid(24)}`,
      userId,
      kind,
      productId,
      orderName: info.name,
      amount: info.price,
      provider: orderProviderValue(provider),
      auto: Boolean(opts.auto),
    })
    .returning();
  return order;
}

/**
 * 결제가 끝난 주문의 상품을 지급한다. 이미 지급했으면 아무것도 하지 않는다(멱등).
 * 상태 전환(pending → paid)과 지급을 한 트랜잭션으로 묶어, 지급이 실패하면 주문도 pending으로 남아 다시 처리할 수 있다.
 */
export async function fulfillOrder(orderId: string, payment: { paymentKey?: string; method?: string } = {}) {
  const order = await db.transaction(async (tx) => {
    const [claimed] = await tx
      .update(orders)
      .set({ status: "paid", paidAt: new Date(), paymentKey: payment.paymentKey, method: payment.method })
      .where(and(eq(orders.id, orderId), eq(orders.status, "pending")))
      .returning();
    if (!claimed) return null;
    const userId = claimed.userId;
    // 탈퇴한 사용자의 주문(연결이 끊긴 주문)은 지급하지 않는다.
    if (!userId) return claimed;

    if (claimed.kind === "charge") {
      const product = findChargeProduct(claimed.productId);
      if (!product) throw new PaymentError("상품 정보를 찾을 수 없습니다");
      await grantPoints(userId, product.amount, "charge", `${claimed.orderName} 충전`, { kind: "paid" }, tx);
      if (product.bonus > 0) {
        await grantPoints(
          userId,
          product.bonus,
          "charge",
          `충전 보너스 ${product.bonus.toLocaleString()}${POINT_NAME}`,
          { kind: "bonus", expiresInDays: null },
          tx,
        );
      }
    } else {
      await grantPass(userId, claimed.productId, claimed.id, tx);
    }
    return claimed;
  });
  if (!order?.userId) return order;
  await notify(order.userId, {
    type: "system",
    title: order.auto ? "자동 충전이 완료됐어요" : "결제가 완료됐어요",
    body: order.orderName,
    href: order.kind === "pass" ? "/store?tab=pass" : "/store?tab=history&view=orders",
  });
  return order;
}

export async function failOrder(orderId: string, userId: string, reason: string) {
  await db
    .update(orders)
    .set({ status: "failed", failReason: reason.slice(0, 300) })
    .where(and(eq(orders.id, orderId), eq(orders.userId, userId), eq(orders.status, "pending")));
}

/** 결제사 콜백처럼 로그인 세션이 없는 요청에서 주문을 실패로 표시한다 (대기 중인 주문만) */
async function failPendingOrder(orderId: string, reason: string) {
  await db
    .update(orders)
    .set({ status: "failed", failReason: reason.slice(0, 300) })
    .where(and(eq(orders.id, orderId), eq(orders.status, "pending")));
}

/** 토스페이먼츠 결제 승인. successUrl의 amount를 주문 금액과 대조한 뒤 승인 API를 호출한다. */
export async function confirmTossPayment(userId: string, input: { orderId: string; paymentKey: string; amount: number }) {
  const [order] = await db.select().from(orders).where(and(eq(orders.id, input.orderId), eq(orders.userId, userId)));
  if (!order) throw new PaymentError("주문을 찾을 수 없습니다");
  if (order.status === "paid") return order;
  if (order.status !== "pending" || order.provider !== "toss") throw new PaymentError("처리할 수 없는 주문입니다");
  if (order.amount !== input.amount) {
    await failOrder(order.id, userId, "결제 금액 불일치");
    throw new PaymentError("결제 금액이 주문과 달라요");
  }

  const auth = Buffer.from(`${process.env.TOSS_SECRET_KEY}:`).toString("base64");
  const res = await fetch("https://api.tosspayments.com/v1/payments/confirm", {
    method: "POST",
    headers: { authorization: `Basic ${auth}`, "content-type": "application/json", "idempotency-key": order.id },
    body: JSON.stringify({ paymentKey: input.paymentKey, orderId: order.id, amount: order.amount }),
    signal: AbortSignal.timeout(30_000),
  });
  const body = (await res.json().catch(() => ({}))) as { status?: string; method?: string; message?: string; code?: string };
  if (!res.ok || body.status !== "DONE") {
    await failOrder(order.id, userId, body.message ?? `HTTP ${res.status}`);
    throw new PaymentError(body.message ?? "결제를 승인하지 못했어요");
  }
  return (await fulfillOrder(order.id, { paymentKey: input.paymentKey, method: body.method })) ?? order;
}

/** 퍼스트페이 결제창이 returnUrl로 보낸 인증 결과 (폼 필드) */
export type FirstPayReturn = {
  mxId: string;
  mxIssueNo: string;
  amount: string;
  code: string;
  message: string;
  fdTid: string;
  approvalUrl: string;
};

export type FirstPayResult = { ok: true; orderId: string } | { ok: false; orderId: string | null; code: string; message: string };

/**
 * 퍼스트페이 returnUrl 처리. 결제창에서 오는 교차 사이트 POST라 로그인 쿠키가 없어 주문번호로 주문을 찾고,
 * 가맹점·금액을 주문과 대조한 뒤 승인한다. 같은 결과가 두 번 와도 한 요청만 승인하도록 fdTid로 주문을 먼저 잡는다.
 * 승인 결과를 모르거나 승인 뒤 지급에 실패하면 망취소해, 돈만 빠져나가고 상품이 없는 일을 막는다.
 */
export async function completeFirstPayReturn(input: FirstPayReturn): Promise<FirstPayResult> {
  const [order] = input.mxIssueNo ? await db.select().from(orders).where(eq(orders.id, input.mxIssueNo)) : [];
  if (!order || !FIRSTPAY_ORDER_PROVIDERS.has(order.provider)) {
    return { ok: false, orderId: null, code: "ORDER_NOT_FOUND", message: "주문을 찾을 수 없어요" };
  }
  const fail = async (code: string, message: string) => {
    await failPendingOrder(order.id, `${code}: ${message}`);
    return { ok: false as const, orderId: order.id, code, message };
  };
  if (order.status === "paid") return { ok: true, orderId: order.id };
  if (order.status !== "pending") {
    return { ok: false, orderId: order.id, code: "ORDER_CLOSED", message: order.failReason ?? "이미 끝난 주문이에요" };
  }
  if (input.code !== "0000") return fail(input.code || "AUTH_FAILED", input.message || "결제 인증을 마치지 못했어요");
  if (input.mxId !== firstPayConfig()?.mxId || !input.fdTid) return fail("INVALID_RESULT", "결제 정보가 올바르지 않아요");
  if (Number(input.amount) !== order.amount) return fail("AMOUNT_MISMATCH", "결제 금액이 주문과 달라요");

  // 이 요청이 승인을 맡는다: 아직 아무도 잡지 않은 대기 주문에 인증 거래번호를 적는다.
  const [claimed] = await db
    .update(orders)
    .set({ paymentKey: input.fdTid })
    .where(and(eq(orders.id, order.id), eq(orders.status, "pending"), isNull(orders.paymentKey)))
    .returning({ id: orders.id });
  if (!claimed) {
    const [current] = await db.select().from(orders).where(eq(orders.id, order.id));
    if (current?.status === "paid") return { ok: true, orderId: order.id };
    if (current && (await recoverStaleFirstPayOrder(current))) {
      return { ok: false, orderId: order.id, code: "APPROVAL_INTERRUPTED", message: "결제 처리가 중단돼 결제를 취소했어요. 다시 시도해 주세요" };
    }
    return { ok: false, orderId: order.id, code: "PROCESSING", message: "결제를 확인하는 중이에요. 잠시 뒤 결제 내역에서 확인해 주세요" };
  }

  const approval = await approveFirstPay({ approvalUrl: input.approvalUrl, mxIssueNo: order.id, fdTid: input.fdTid }).catch((err: unknown) => {
    console.error("[firstpay:approve]", err);
    return null;
  });
  if (!approval || approval.status === "unknown") {
    // 승인됐는지 알 수 없다(응답 없음·거래 결과 누락): 승인됐을 수 있으니 망취소한다.
    await netCancel(order, undefined, approval ? `승인 결과 불명(${approval.code})` : "승인 응답 없음");
    return fail("APPROVAL_UNKNOWN", "결제 승인 결과를 받지 못해 결제를 취소했어요. 다시 시도해 주세요");
  }
  if (approval.status === "declined") return fail(approval.code, approval.message);
  if (approval.mxIssueNo !== order.id || approval.amount !== order.amount) {
    await netCancel(order, approval.tid, "승인 금액·주문번호 불일치");
    return fail("AMOUNT_MISMATCH", "승인 금액이 주문과 달라 결제를 취소했어요");
  }

  try {
    await fulfillOrder(order.id, { paymentKey: approval.tid, method: approval.method });
  } catch (err) {
    console.error("[firstpay:fulfill]", err);
  }
  // 알림 발송 실패처럼 지급 뒤에 난 오류도 있으니, 취소 여부는 실제 주문 상태로 정한다.
  const [after] = await db.select({ status: orders.status }).from(orders).where(eq(orders.id, order.id));
  if (after?.status === "paid") return { ok: true, orderId: order.id };
  await netCancel(order, approval.tid, "상품 지급 실패");
  return fail("FULFILL_FAILED", "상품을 지급하지 못해 결제를 취소했어요. 잠시 후 다시 시도해 주세요");
}

/**
 * 승인을 맡은 요청이 끝나지 못하고 멈춘 주문(대기 + 인증 거래번호 선점 + FIRSTPAY_STALE_CLAIM_MS 경과)을 정리한다.
 * 승인됐는지 알 수 없으니 망취소한 뒤 실패로 둔다. 같은 결과의 재전송·결과 화면·매일 정기 작업에서 부른다. 정리했으면 true.
 */
export async function recoverStaleFirstPayOrder(order: Order, now = Date.now()) {
  if (order.status !== "pending" || !FIRSTPAY_ORDER_PROVIDERS.has(order.provider) || !order.paymentKey) return false;
  if (now - order.updatedAt.getTime() < FIRSTPAY_STALE_CLAIM_MS) return false;
  await netCancel(order, undefined, "승인 처리 중단");
  // 망취소에 실패했으면 netCancel이 '확인 필요' 사유로 이미 실패 처리했다.
  await failPendingOrder(order.id, "승인 처리 중단: 망취소로 결제를 취소함");
  return true;
}

/** 매일 정기 작업: 승인 도중 멈춘 퍼스트페이 주문을 모두 정리하고 정리한 수를 돌려준다 */
export async function recoverStaleFirstPayOrders() {
  const stuck = await db
    .select()
    .from(orders)
    .where(
      and(
        eq(orders.status, "pending"),
        inArray(orders.provider, [...FIRSTPAY_ORDER_PROVIDERS]),
        isNotNull(orders.paymentKey),
        lt(orders.updatedAt, new Date(Date.now() - FIRSTPAY_STALE_CLAIM_MS)),
      ),
    )
    .limit(100);
  let recovered = 0;
  for (const order of stuck) if (await recoverStaleFirstPayOrder(order)) recovered++;
  return recovered;
}

/** 망취소. 실패하면 결제사 관리 화면에서 직접 취소해야 하므로 그 사실을 주문 실패 사유에 남긴다 */
async function netCancel(order: Order, tid: string | undefined, reason: string) {
  const result = await cancelFirstPay({ orderId: order.id, createdAt: order.createdAt, amount: order.amount, tid, net: true, reason }).catch(
    (err: unknown) => ({ ok: false, code: "NO_RESPONSE", message: err instanceof Error ? err.message : String(err) }),
  );
  if (result.ok) return;
  console.error("[firstpay:net-cancel]", order.id, result.code, result.message);
  await failPendingOrder(order.id, `${reason}: 망취소 실패(${result.code}), 결제사 관리 화면에서 취소 확인 필요`);
}

/** 모의 결제: 주문을 만들자마자 지급한다. */
export async function payMock(userId: string, kind: OrderKind, productId: string, opts: { auto?: boolean } = {}): Promise<Order> {
  if (paymentProvider() !== "mock") throw new PaymentError("모의 결제를 쓸 수 없는 환경이에요");
  const order = await createOrder(userId, kind, productId, opts);
  return (await fulfillOrder(order.id, { method: "모의 결제" })) ?? order;
}

/**
 * 자동 충전: 잔액이 기준 아래로 내려가면 설정한 상품을 충전한다.
 * 카드 자동결제(퍼스트페이 정기결제 빌키·토스페이먼츠 빌링)는 별도 신청·카드사 심사가 필요해, 현재는 모의 결제 환경에서만 동작한다.
 */
export async function maybeAutoRecharge(userId: string, balance: number) {
  if (paymentProvider() !== "mock") return;
  const [setting] = await db.select().from(autoRecharges).where(eq(autoRecharges.userId, userId));
  if (!setting?.enabled || balance >= setting.threshold) return;
  // 연속 실행 방지: 1분 안에 다시 충전하지 않는다.
  if (setting.lastChargedAt && Date.now() - setting.lastChargedAt.getTime() < 60_000) return;
  await db.update(autoRecharges).set({ lastChargedAt: new Date() }).where(eq(autoRecharges.userId, userId));
  try {
    await payMock(userId, "charge", setting.productId, { auto: true });
    await db.update(autoRecharges).set({ failCount: 0 }).where(eq(autoRecharges.userId, userId));
  } catch (err) {
    console.error("[auto-recharge]", err);
    await db
      .update(autoRecharges)
      .set({ failCount: setting.failCount + 1, enabled: setting.failCount + 1 < 3 })
      .where(eq(autoRecharges.userId, userId));
  }
}
