import "server-only";
import { and, asc, eq, isNotNull, isNull, lt } from "drizzle-orm";
import { db } from "@/db";
import { orders, user, type Order } from "@/db/schema";
import { chargeGiftTaken } from "@/lib/coupon-gifts";
import { checkTossChargeLimit, failOrder, fulfillOrder, GIFT_TAKEN, paymentProviderFor, PaymentError } from "@/lib/payments";
import { tossSecret, type Buyer } from "@/lib/toss-review";

const PAYMENTS = "https://api.tosspayments.com/v1/payments";
const WAIT = "승인 결과를 확인하고 있어요. 다시 결제하지 말고 잠시 후 결제 내역에서 확인해 주세요.";
type AuthResult = { orderId: string; paymentKey: string; amount: number };
type Payment = Partial<AuthResult> & {
  status?: string; totalAmount?: number; balanceAmount?: number; currency?: string; method?: string; code?: string;
};

async function request(order: Order, confirm: boolean): Promise<Payment | null> {
  const secret = tossSecret(order.provider);
  if (!secret || !order.paymentKey) return null;
  try {
    const res = await fetch(confirm ? PAYMENTS + "/confirm" : PAYMENTS + "/orders/" + encodeURIComponent(order.id), {
      method: confirm ? "POST" : "GET",
      headers: {
        authorization: "Basic " + Buffer.from(secret + ":").toString("base64"),
        ...(confirm && { "content-type": "application/json", "idempotency-key": order.id }),
      },
      body: confirm ? JSON.stringify({ paymentKey: order.paymentKey, orderId: order.id, amount: order.amount }) : undefined,
      cache: "no-store",
      signal: AbortSignal.timeout(confirm ? 60_000 : 10_000),
    });
    const body = await res.json() as Payment;
    if (!res.ok) {
      if (confirm && res.status === 400 && ["REJECT_CARD_COMPANY", "EXCEED_MAX_AMOUNT", "INVALID_CARD_EXPIRATION", "NOT_ENOUGH_BALANCE"].includes(body?.code ?? "")) {
        return { code: body.code, status: "DECLINED" };
      }
      return null;
    }
    // 요청값·총액·통화·남은 금액 모두 일치해야 지급한다. 잘못된 응답은 실패로 추측하지 않는다.
    if (body.orderId !== order.id || body.paymentKey !== order.paymentKey || body.totalAmount !== order.amount || body.currency !== "KRW") return null;
    if (body.status === "DONE" && (body.balanceAmount !== order.amount || (body.method != null && typeof body.method !== "string"))) return null;
    return body;
  } catch {
    // 타임아웃, 응답 유실, JSON 파싱 실패는 토스에서 승인됐을 수도 있다.
    return null;
  }
}

async function settle(order: Order, result: Payment | null) {
  if (result?.status === "DONE") {
    await fulfillOrder(order.id, { paymentKey: order.paymentKey!, method: result.method ?? "카드" });
    return;
  }
  if (["ABORTED", "EXPIRED", "CANCELED", "DECLINED"].includes(result?.status ?? "")) {
    await db.update(orders).set({ status: "failed", failReason: "토스 결제가 승인되지 않았거나 취소됐어요." })
      .where(and(eq(orders.id, order.id), eq(orders.status, "pending"), eq(orders.paymentKey, order.paymentKey!)));
    return;
  }
  throw new PaymentError(WAIT);
}

/** 인증 직후에만 승인한다. 선점 후 중단·동시 재진입 시에는 저장된 주문으로 조회만 한다. */
export async function confirmTossPayment(buyer: Buyer, input: AuthResult) {
  if (paymentProviderFor(buyer) !== "toss") throw new PaymentError("토스 결제를 이용할 수 없어요.");
  const { orderId, amount, paymentKey } = input;
  const claimed = await db.transaction(async (tx) => {
    // 사용자별로 합산·선점을 직렬화한다. 지급 중인 주문을 다시 잠그면 지갑과 잠금 순서가 엇갈린다.
    await tx.select({ id: user.id }).from(user).where(eq(user.id, buyer.id)).for("update");
    const [order] = await tx.select().from(orders)
      .where(and(eq(orders.id, orderId), eq(orders.userId, buyer.id), eq(orders.provider, "toss_test"), eq(orders.auto, false)));
    if (!order) throw new PaymentError("주문을 찾을 수 없어요.");
    if (order.status !== "pending") return null;
    if (order.paymentKey) return { order, confirm: false };
    if (!paymentKey || paymentKey.length > 200 || order.amount !== amount) throw new PaymentError("결제 정보가 주문과 달라요.");
    if (order.kind === "charge") await checkTossChargeLimit(buyer.id, amount, tx);
    if (await chargeGiftTaken(order, tx)) {
      await tx.update(orders).set({ status: "failed", failReason: GIFT_TAKEN }).where(and(eq(orders.id, order.id), eq(orders.status, "pending"), isNull(orders.paymentKey)));
      return null;
    }
    const [saved] = await tx.update(orders).set({ paymentKey })
      .where(and(eq(orders.id, order.id), eq(orders.status, "pending"), isNull(orders.paymentKey))).returning();
    return saved ? { order: saved, confirm: true } : null;
  });
  if (!claimed) return;
  const initial = claimed.confirm ? await request(claimed.order, true) : null;
  await settle(claimed.order, initial ?? (await request(claimed.order, false)));
}

/** 실패 URL과 결제창 닫기는 승인 선점 전만 처리한다. 다른 결제사의 주문은 건드리지 않는다. */
export async function abandonTossOrder(buyer: Buyer, orderId: string, reason: string) {
  if (paymentProviderFor(buyer) !== "toss") return;
  await failOrder(orderId, buyer.id, reason, "toss");
}

/** 결제 결과 화면에 돌아오지 못했거나 승인 후 지급에 실패한 주문도 정기 작업에서 복구한다. */
export async function recoverTossOrders() {
  if (!tossSecret("toss_test")) return 0;
  const pending = await db.select().from(orders).where(and(
    eq(orders.provider, "toss_test"), eq(orders.status, "pending"), isNotNull(orders.paymentKey),
    lt(orders.updatedAt, new Date(Date.now() - 5 * 60_000)),
  )).orderBy(asc(orders.updatedAt)).limit(10);
  const results = await Promise.allSettled(pending.map(async (order) => settle(order, await request(order, false))));
  for (const [i, result] of results.entries()) {
    if (result.status === "rejected") {
      console.error("[toss:reconcile] 승인 확인 필요", pending[i].id);
      await db.update(orders).set({ updatedAt: new Date() }).where(and(eq(orders.id, pending[i].id), eq(orders.status, "pending")));
    }
  }
  return results.filter((r) => r.status === "fulfilled").length;
}
