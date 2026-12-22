import "server-only";
import { and, asc, eq, inArray, isNotNull, isNull, lt } from "drizzle-orm";
import { db } from "@/db";
import { orders, user, type Order } from "@/db/schema";
import { chargeGiftTaken } from "@/lib/coupon-gifts";
import { PAY_METHOD_LABEL } from "@/lib/pay-methods";
import { checkTossChargeLimit, failOrder, fulfillOrder, GIFT_TAKEN, paymentProviderFor, PaymentError } from "@/lib/payments";
import { isTossOrder, tossSecret, type Buyer } from "@/lib/toss-review";

const PAYMENTS = "https://api.tosspayments.com/v1/payments";
const WAIT = "승인 결과를 확인하고 있어요. 다시 결제하지 말고 잠시 후 결제 내역에서 확인해 주세요.";
const NOT_APPROVED = "토스 결제가 승인되지 않았거나 취소됐어요.";
/** 토스가 승인 실패로 끝낸 결제. DECLINED에 없는 코드로 거절되면 조회 결과에서 이 상태를 본다 */
const ABORTED = "결제가 승인되지 않았어요. 다른 카드나 결제수단으로 결제해 주세요.";
/** 이 시간이 지나도 토스에 결제 기록이 없으면 청구되지 않은 주문으로 정리한다 */
const MISSING_AFTER_MS = 24 * 60 * 60_000;

type AuthResult = { orderId: string; paymentKey: string; amount: number };
type Payment = Partial<AuthResult> & {
  status?: string; totalAmount?: number; balanceAmount?: number; currency?: string; method?: string; code?: string;
  easyPay?: { provider?: string } | null;
};

/**
 * 승인 요청에 이 코드로 답하면 청구되지 않은 것이 확실하다. 나머지 오류는 결과를 조회해 확인한다.
 * 값은 결제 내역과 결과 화면에 그대로 보인다.
 */
const DECLINED: Record<string, string> = {
  REJECT_CARD_COMPANY: "카드사나 간편결제사에서 결제를 거절했어요. 한도와 이용 설정을 확인하거나 다른 결제수단으로 결제해 주세요.",
  REJECT_CARD_PAYMENT: "한도를 넘었거나 잔액이 부족해 결제되지 않았어요.",
  REJECT_ACCOUNT_PAYMENT: "잔액이 부족해 결제되지 않았어요.",
  NOT_ENOUGH_BALANCE: "잔액이 부족해 결제되지 않았어요.",
  EXCEED_MAX_AMOUNT: "거래 한도를 넘어 결제되지 않았어요.",
  EXCEED_MAX_PAYMENT_AMOUNT: "하루 결제 가능 금액을 넘어 결제되지 않았어요.",
  EXCEED_MAX_DAILY_PAYMENT_COUNT: "하루 결제 가능 횟수를 넘어 결제되지 않았어요.",
  INVALID_CARD_COMPANY: "지금은 이 카드로 결제할 수 없어요. 다른 카드나 결제수단으로 결제해 주세요.",
  INVALID_CARD_EXPIRATION: "카드 유효기간이 지났거나 올바르지 않아 결제되지 않았어요.",
  INVALID_REJECT_CARD: "사용할 수 없는 카드라 결제되지 않았어요. 카드사에 문의해 주세요.",
  INVALID_STOPPED_CARD: "정지된 카드라 결제되지 않았어요.",
  INVALID_CARD_LOST_OR_STOLEN: "분실 또는 도난 신고된 카드라 결제되지 않았어요.",
  NOT_FOUND_PAYMENT_SESSION: "결제 인증 시간이 지나 결제되지 않았어요. 다시 결제해 주세요.",
};

const keyHeader = (secret: string) => "Basic " + Buffer.from(secret + ":").toString("base64");

async function request(order: Order, confirm: boolean): Promise<Payment | null> {
  const secret = tossSecret(order.provider);
  if (!secret || !order.paymentKey) return null;
  try {
    const res = await fetch(confirm ? PAYMENTS + "/confirm" : PAYMENTS + "/orders/" + encodeURIComponent(order.id), {
      method: confirm ? "POST" : "GET",
      headers: {
        authorization: keyHeader(secret),
        ...(confirm && { "content-type": "application/json", "idempotency-key": order.id }),
      },
      body: confirm ? JSON.stringify({ paymentKey: order.paymentKey, orderId: order.id, amount: order.amount }) : undefined,
      cache: "no-store",
      signal: AbortSignal.timeout(confirm ? 60_000 : 10_000),
    });
    const body = await res.json() as Payment;
    if (!res.ok) {
      const code = body?.code ?? "";
      if (confirm && res.status < 500 && Object.hasOwn(DECLINED, code)) return { code, status: "DECLINED" };
      if (!confirm && res.status === 404 && code === "NOT_FOUND_PAYMENT") return { code, status: "MISSING" };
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

/** 간편결제는 method가 모두 "간편결제"로 와서 실제 수단 이름(카카오페이 등)을 남긴다 */
function paidMethod(result: Payment) {
  const easy = result.easyPay?.provider;
  // 상점관리자의 API 버전이 1.4 이하면 토스페이가 "토스결제"로 온다.
  if (easy === "토스결제") return PAY_METHOD_LABEL.tosspay;
  return (typeof easy === "string" && easy.trim().slice(0, 40)) || result.method || "카드";
}

async function closeUnpaid(order: Order, reason: string) {
  await db.update(orders).set({ status: "failed", failReason: reason })
    .where(and(eq(orders.id, order.id), eq(orders.status, "pending"), eq(orders.paymentKey, order.paymentKey!)));
}

async function settle(order: Order, result: Payment | null) {
  if (result?.status === "DONE") {
    await fulfillOrder(order.id, { paymentKey: order.paymentKey!, method: paidMethod(result) });
    return;
  }
  if (result?.status === "DECLINED") return closeUnpaid(order, `${result.code}: ${DECLINED[result.code!]}`);
  if (result?.status === "ABORTED") return closeUnpaid(order, ABORTED);
  if (["EXPIRED", "CANCELED"].includes(result?.status ?? "")) return closeUnpaid(order, NOT_APPROVED);
  // 결제 기록이 없는 주문이 하루 한도를 계속 차지하지 않게 한다. 바로 닫지 않는 것은 승인 직후의 조회 지연 때문이다.
  if (result?.status === "MISSING" && Date.now() - order.createdAt.getTime() > MISSING_AFTER_MS) {
    console.error("[toss:reconcile] 토스에 결제 기록 없음", order.id);
    return closeUnpaid(order, "토스페이먼츠에 결제 기록이 없어 주문을 닫았어요.");
  }
  throw new PaymentError(WAIT);
}

/** 인증 직후에만 승인한다. 선점 후 중단·동시 재진입 시에는 저장된 주문으로 조회만 한다. */
async function confirm(owner: string, input: AuthResult) {
  const { orderId, amount, paymentKey } = input;
  const claimed = await db.transaction(async (tx) => {
    // 사용자별로 합산·선점을 직렬화한다. 지급 중인 주문을 다시 잠그면 지갑과 잠금 순서가 엇갈린다.
    await tx.select({ id: user.id }).from(user).where(eq(user.id, owner)).for("update");
    const [order] = await tx.select().from(orders)
      .where(and(eq(orders.id, orderId), eq(orders.userId, owner), inArray(orders.provider, ["toss", "toss_test"]), eq(orders.auto, false)));
    if (!order) throw new PaymentError("주문을 찾을 수 없어요.");
    if (order.status !== "pending") return null;
    if (order.paymentKey) return { order, confirm: false };
    if (!paymentKey || paymentKey.length > 200 || order.amount !== amount) throw new PaymentError("결제 정보가 주문과 달라요.");
    // 키가 없으면 선점하지 않는다. 승인하지 못한 채 확인 중으로 남기지 않기 위해서다.
    if (!tossSecret(order.provider)) throw new PaymentError("토스 결제를 이용할 수 없어요.");
    if (order.kind === "charge") await checkTossChargeLimit(owner, amount, order.provider as "toss" | "toss_test", tx);
    // 고른 2배 혜택을 다른 결제가 먼저 썼으면 승인을 요청하지 않는다. 결과 화면이 이 이유를 보여 준다.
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

/** 로그인한 주문자가 결과 화면을 열었을 때. 심사 테스트 주문은 심사 계정과 테스트 키가 그대로일 때만 승인한다. */
export async function confirmTossPayment(buyer: Buyer, input: AuthResult) {
  const [order] = await db.select({ provider: orders.provider }).from(orders).where(and(eq(orders.id, input.orderId), eq(orders.userId, buyer.id)));
  if (!order || !isTossOrder(order.provider)) throw new PaymentError("주문을 찾을 수 없어요.");
  if (order.provider === "toss_test" && paymentProviderFor(buyer) !== "toss") throw new PaymentError("토스 결제를 이용할 수 없어요.");
  await confirm(buyer.id, input);
}

/**
 * 결제창의 successUrl 처리. 카카오톡·토스 앱을 거쳐 다른 브라우저로 돌아오면 로그인 쿠키가 없을 수 있어 주문번호로 주문자를 찾는다.
 * paymentKey는 토스가 발급하고 승인 때 토스가 주문번호·금액과 대조하므로, 로그인 없이도 남의 결제를 가로챌 수 없다.
 * 이 시간을 놓치면 인증이 만료돼 고객은 결제했다고 생각하는데 크라운이 들어오지 않는다.
 */
export async function confirmTossReturn(input: AuthResult) {
  const [order] = await db.select({ userId: orders.userId, provider: orders.provider }).from(orders).where(eq(orders.id, input.orderId));
  if (!order?.userId || !isTossOrder(order.provider)) throw new PaymentError("주문을 찾을 수 없어요.");
  try {
    await confirm(order.userId, input);
  } catch (err) {
    // 한도 초과처럼 승인을 요청하기 전에 멈췄으면 청구되지 않았다. 결과 화면에서 이유를 볼 수 있게 닫는다.
    // 승인을 요청한 주문은 결제 키가 적혀 있어 여기서 닫히지 않고 확인 중으로 남는다(failOrder).
    if (err instanceof PaymentError) await failOrder(input.orderId, order.userId, err.message, "toss");
    throw err;
  }
}

/** 실패 URL과 결제창 닫기는 승인 선점 전만 처리한다. 다른 사람이나 다른 결제사의 주문은 건드리지 않는다. */
export async function abandonTossOrder(buyer: Buyer, orderId: string, reason: string) {
  await failOrder(orderId, buyer.id, reason, "toss");
}

/**
 * 결제 결과 화면에 돌아오지 못했거나 승인 후 지급에 실패한 주문도 정기 작업에서 복구한다.
 * 새 결제를 닫은 뒤에도 시크릿 키가 남아 있으면 이미 시작한 주문을 끝까지 처리한다.
 */
export async function recoverTossOrders() {
  const providers = ["toss", "toss_test"].filter((provider) => tossSecret(provider));
  if (!providers.length) return 0;
  const pending = await db.select().from(orders).where(and(
    inArray(orders.provider, providers), eq(orders.status, "pending"), isNotNull(orders.paymentKey),
    lt(orders.updatedAt, new Date(Date.now() - 5 * 60_000)),
  )).orderBy(asc(orders.updatedAt)).limit(20);
  const results = await Promise.allSettled(pending.map(async (order) => settle(order, await request(order, false))));
  for (const [i, result] of results.entries()) {
    if (result.status === "rejected") {
      console.error("[toss:reconcile] 승인 확인 필요", pending[i].id);
      await db.update(orders).set({ updatedAt: new Date() }).where(and(eq(orders.id, pending[i].id), eq(orders.status, "pending")));
    }
  }
  return results.filter((r) => r.status === "fulfilled").length;
}
