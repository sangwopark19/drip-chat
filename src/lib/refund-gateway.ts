import "server-only";
import { isTossOrder, tossSecret } from "@/lib/toss-review";
import { RefundError } from "@/lib/refund-policy";
import type { Order, OrderRefund } from "@/db/schema";
import { cancelFirstPay, cancelFirstPayBilling, firstPayConfig, firstPayIssueDate, firstPayRefundedAmount } from "@/lib/firstpay";

export function refundGatewayIssue(order: Order) {
  if (order.provider === "mock") return null;
  if (isTossOrder(order.provider)) return tossSecret(order.provider) && order.paymentKey ? null : "토스 결제 키 또는 원거래 키가 없어요.";
  if (order.provider !== "firstpay" && order.provider !== "firstpay_test") return "이 결제사는 관리자 환불을 지원하지 않아요.";
  const config = firstPayConfig();
  return config && config.live === (order.provider === "firstpay") ? null : "이 주문의 퍼스트페이 환경과 현재 가맹점 설정이 달라요.";
}

function tossRequest(order: Order, refund?: OrderRefund) {
  const secret = tossSecret(order.provider);
  if (!secret) throw new RefundError("주문과 일치하는 토스 키가 없어요.");
  const base = "https://api.tosspayments.com/v1/payments/" + encodeURIComponent(order.paymentKey!);
  return fetch(refund ? base + "/cancel" : base, {
    method: refund ? "POST" : "GET",
    headers: {
      authorization: "Basic " + Buffer.from(secret + ":").toString("base64"),
      ...(refund && { "content-type": "application/json", "idempotency-key": refund.id }),
    },
    body: refund ? JSON.stringify({ cancelReason: refund.reason, cancelAmount: refund.amount }) : undefined,
    cache: "no-store",
    signal: AbortSignal.timeout(60_000),
  });
}

type TossPayment = { orderId?: string; paymentKey?: string; totalAmount?: number; balanceAmount?: number; status?: string };

function tossCanceled(order: Order, body: TossPayment) {
  const balance = body.balanceAmount;
  if (
    body.orderId !== order.id ||
    body.paymentKey !== order.paymentKey ||
    body.totalAmount !== order.amount ||
    typeof balance !== "number" ||
    !Number.isSafeInteger(balance) ||
    balance < 0 ||
    balance > order.amount ||
    body.status !== (balance === 0 ? "CANCELED" : balance === order.amount ? "DONE" : "PARTIAL_CANCELED")
  ) {
    throw new RefundError("토스페이먼츠의 주문과 취소 금액을 대조할 수 없어요.");
  }
  return order.amount - balance;
}

export async function gatewayRefundedAmount(order: Order) {
  const issue = refundGatewayIssue(order);
  if (issue) throw new RefundError(issue);
  if (order.provider === "mock") return order.refundedAmount;
  if (!isTossOrder(order.provider)) return firstPayRefundedAmount(order);
  const response = await tossRequest(order);
  if (!response.ok) throw new RefundError("토스페이먼츠에서 원거래를 조회하지 못했어요.");
  return tossCanceled(order, await response.json());
}

// 중복·응답 지연은 잔액 조회가 잠시 원래 금액이어도 나중에 승인될 수 있다. 명확한 거절만 즉시 보류 해제한다.
const firstPayDeclines = new Set(["P447", "P449", "P500", "P503", "P504", "P505", "P514"]);
const tossDeclines = new Set(["NOT_CANCELABLE_AMOUNT", "NOT_SUPPORTED_PARTIAL_CANCEL", "FORBIDDEN_REQUEST", "INVALID_REQUEST"]);

type CancelResult = { state: "completed" | "declined" | "unknown"; message: string };

export async function cancelAtGateway(order: Order, refund: OrderRefund): Promise<CancelResult> {
  if (order.provider === "mock") return { state: "completed", message: "모의 결제 취소" };
  if (isTossOrder(order.provider)) {
    const res = await tossRequest(order, refund);
    const body = await res.json();
    if (res.ok && tossCanceled(order, body) === refund.previousAmount + refund.amount)
      return { state: "completed", message: "토스 취소 완료" };
    return {
      state: !res.ok && tossDeclines.has(body.code) ? "declined" : "unknown",
      message: String(body.message ?? "토스 취소 결과 확인 필요"),
    };
  }
  const input = { orderId: order.id, createdAt: order.createdAt, amount: refund.amount };
  const result = order.auto
    ? await cancelFirstPayBilling({ ...input, partial: refund.amount < order.amount })
    : await cancelFirstPay({
        ...input,
        method: order.method,
        tid: order.paymentKey ?? undefined,
        reason: Array.from(refund.reason).slice(0, 64).join(""),
        subOrderNo: refund.amount < order.amount ? refund.id.replaceAll("-", "").slice(0, 12) : undefined,
      });
  if (
    result.ok &&
    result.orderId === order.id &&
    result.mxId === firstPayConfig()?.mxId &&
    result.issueDate === firstPayIssueDate(order.createdAt) &&
    Number(result.amount) === refund.amount
  ) {
    return { state: "completed", message: "퍼스트페이 취소 완료" };
  }
  return {
    state: result.rejected && firstPayDeclines.has(result.code) ? "declined" : "unknown",
    message: [result.code, result.message].filter(Boolean).join(" "),
  };
}
