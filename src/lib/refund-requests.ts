import "server-only";
import { and, eq } from "drizzle-orm";
import { companyEmail } from "@/components/legal/company";
import { won } from "@/components/store/format";
import { db } from "@/db";
import { adminActions, orderRefunds, orders, refundRequests, type Order, type RefundRequest } from "@/db/schema";
import { notify } from "@/lib/notifications";
import { refundTerms } from "@/lib/order-refunds";
import type { Executor } from "@/lib/points";
import { lockWallet } from "@/lib/refund-entitlements";
import { RefundError, quoteRefund, refundDueAt, type RefundTerms } from "@/lib/refund-policy";

/*
 * 회원이 상점 결제 내역에서 내는 환불 신청 (이용약관 '청약철회와 환불').
 * - 신청은 기록만 남긴다. 크라운을 묶지 않고 카드도 취소하지 않는다. 카드 취소는 관리자가 환불 관리에서 처리할 때만 실행한다.
 * - 예상 환불 금액은 관리자 환불과 같은 계산(refundTerms + quoteRefund의 일반 청약철회)으로 구한다.
 *   결제 오류·회사 귀책·미성년자 결제 취소처럼 전액 환불 사유는 자료 확인이 필요해 메일로 받는다.
 * - 신청한 뒤에는 그 시각을 기준으로 7일 이내인지 보므로, 처리가 늦어져도 수수료가 붙지 않는다(refundTerms).
 */

const HISTORY_HREF = "/store?tab=history&view=orders";

export type RefundPreview = {
  orderId: string;
  orderName: string;
  amount: number;
  paidAt: Date | null;
  terms: RefundTerms;
};

const byMail = () => (companyEmail() ? `이메일(${companyEmail()})` : "이메일");

/** 관리자용 차단 사유를 회원에게 보여 줄 말로 바꾼다. 앱에서 금액을 계산할 수 없는 결제는 메일 신청으로 안내한다. */
function memberBlocked(order: Order, blocked: string | null) {
  if (order.status !== "paid") return "결제가 끝난 주문만 환불을 신청할 수 있어요.";
  return blocked ? `이 결제는 앱에서 환불 금액을 계산할 수 없어요. ${byMail()}로 신청해 주시면 확인해 드려요.` : null;
}

/** 이미 신청했거나 관리자가 환불을 처리하고 있는 주문인지 */
async function openIssue(tx: Executor, orderId: string) {
  const [processing] = await tx
    .select({ id: orderRefunds.id })
    .from(orderRefunds)
    .where(and(eq(orderRefunds.orderId, orderId), eq(orderRefunds.status, "pending")))
    .limit(1);
  if (processing) return "이 결제는 환불을 처리하고 있어요.";
  const [requested] = await tx
    .select({ id: refundRequests.id })
    .from(refundRequests)
    .where(and(eq(refundRequests.orderId, orderId), eq(refundRequests.status, "requested")))
    .limit(1);
  return requested ? "이미 환불을 신청한 결제예요." : null;
}

async function memberTerms(order: Order, tx: Executor): Promise<RefundTerms> {
  const issue = await openIssue(tx, order.id);
  const { terms } = await refundTerms(order, tx);
  return { ...terms, blocked: issue ?? memberBlocked(order, terms.blocked) };
}

/** 신청 화면에 보여 줄 환불 조건. 수량별 예상 금액은 화면이 quoteRefund로 계산한다. */
export async function previewRefundRequest(userId: string, orderId: string): Promise<RefundPreview> {
  const [order] = await db
    .select()
    .from(orders)
    .where(and(eq(orders.id, orderId), eq(orders.userId, userId)));
  if (!order) throw new RefundError("주문을 찾을 수 없어요.");
  return { orderId: order.id, orderName: order.orderName, amount: order.amount, paidAt: order.paidAt, terms: await memberTerms(order, db) };
}

export type RefundRequestInput = {
  orderId: string;
  /** 환불할 충전 크라운 수 (이용권은 0) */
  crowns: number;
  reason: string;
  /** 화면에 보여 준 예상 환불 금액. 그 사이 잔액이 바뀌었으면 다시 확인하게 한다 */
  expectedAmount: number;
};

export async function createRefundRequest(userId: string, input: RefundRequestInput): Promise<RefundRequest> {
  const { request, orderName } = await db.transaction(async (tx) => {
    // 관리자 환불과 같은 순서(지갑 → 주문)로 잠근다.
    await lockWallet(tx, userId);
    const [order] = await tx
      .select()
      .from(orders)
      .where(and(eq(orders.id, input.orderId), eq(orders.userId, userId)))
      .for("update");
    if (!order) throw new RefundError("주문을 찾을 수 없어요.");
    const terms = await memberTerms(order, tx);
    const quote = quoteRefund(terms, "withdrawal", input.crowns);
    if (typeof quote === "string") throw new RefundError(quote);
    if (quote.amount !== input.expectedAmount) throw new RefundError("남은 크라운이 바뀌어 환불 금액이 달라졌어요. 금액을 다시 확인해 주세요.");
    const [row] = await tx
      .insert(refundRequests)
      .values({
        orderId: order.id,
        userId,
        crowns: order.kind === "charge" ? quote.crowns : 0,
        reason: input.reason,
        quotedAmount: quote.amount,
        quotedFee: quote.fee,
        quotedBonus: quote.bonus,
      })
      .returning();
    return { request: row, orderName: order.orderName };
  });
  await notify(userId, {
    type: "system",
    title: "환불 신청을 접수했어요",
    body: `${orderName} · 예상 환불 금액 ${won(request.quotedAmount)} · ${dueLabel(request.createdAt)}까지 처리해 드려요.`,
    href: HISTORY_HREF,
  });
  return request;
}

const dueFormat = new Intl.DateTimeFormat("ko-KR", { timeZone: "Asia/Seoul", month: "long", day: "numeric", weekday: "short" });
/** "12월 10일 (목)": 신청을 받은 날부터 3영업일이 되는 날 */
export const dueLabel = (requestedAt: Date) => dueFormat.format(refundDueAt(requestedAt));

/** 회원이 처리 전에 신청을 거둔다. 관리자가 이미 카드 취소를 보낸 뒤에는 취소할 수 없다. */
export async function cancelRefundRequest(userId: string, id: string) {
  return db.transaction(async (tx) => {
    // 환불 완료 처리(finish)가 지갑을 먼저 잠그므로 같은 순서로 잠가 완료와 취소가 엇갈리지 않게 한다.
    await lockWallet(tx, userId);
    const [request] = await tx
      .select()
      .from(refundRequests)
      .where(and(eq(refundRequests.id, id), eq(refundRequests.userId, userId)))
      .for("update");
    if (!request) throw new RefundError("환불 신청을 찾을 수 없어요.");
    if (request.status !== "requested") throw new RefundError("이미 처리된 신청이에요.");
    const [processing] = await tx
      .select({ id: orderRefunds.id })
      .from(orderRefunds)
      .where(and(eq(orderRefunds.orderId, request.orderId), eq(orderRefunds.status, "pending")))
      .limit(1);
    if (processing) throw new RefundError("환불을 처리하고 있어 취소할 수 없어요.");
    const [updated] = await tx.update(refundRequests).set({ status: "canceled", handledAt: new Date() }).where(eq(refundRequests.id, id)).returning();
    return updated;
  });
}

/** 관리자가 신청을 반려하고 사유를 회원에게 알린다. 환불하려면 반려하지 말고 환불 관리에서 처리한다(완료되면 신청이 함께 닫힌다). */
export async function rejectRefundRequest(adminId: string, id: string, reply: string) {
  const request = await db.transaction(async (tx) => {
    const [row] = await tx.select().from(refundRequests).where(eq(refundRequests.id, id)).for("update");
    if (!row) throw new RefundError("환불 신청을 찾을 수 없어요.");
    if (row.status !== "requested") throw new RefundError("이미 처리된 신청이에요.");
    const [processing] = await tx
      .select({ id: orderRefunds.id })
      .from(orderRefunds)
      .where(and(eq(orderRefunds.orderId, row.orderId), eq(orderRefunds.status, "pending")))
      .limit(1);
    if (processing) throw new RefundError("처리 중인 환불이 있어요. 먼저 결제사 결과를 확인하세요.");
    const [updated] = await tx
      .update(refundRequests)
      .set({ status: "rejected", reply, handledBy: adminId, handledAt: new Date() })
      .where(eq(refundRequests.id, id))
      .returning();
    await tx.insert(adminActions).values({
      adminId,
      targetType: "order",
      targetId: row.orderId,
      action: "환불 신청 반려",
      note: `${row.id} · ${reply}`.slice(0, 500),
    });
    return updated;
  });
  if (request.userId) {
    await notify(request.userId, {
      type: "system",
      title: "환불 신청을 처리하지 못했어요",
      body: `${reply} · 궁금한 점은 ${byMail()}로 문의해 주세요.`,
      href: HISTORY_HREF,
    });
  }
  return request;
}
