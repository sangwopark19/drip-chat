import "server-only";
import { and, desc, eq, gt, inArray, sql } from "drizzle-orm";
import { db } from "@/db";
import {
  adminActions,
  notifications,
  orderRefunds,
  orders,
  pointLots,
  refundRequests,
  starTransactions,
  user,
  userPasses,
  type Order,
  type OrderRefund,
} from "@/db/schema";
import { FirstPayError } from "@/lib/firstpay";
import { paidClaimUntil, paidExpiresAt } from "@/lib/paid-expiry";
import { expireUserLots, type Executor } from "@/lib/points";
import { adjustRefundLots, lockWallet, refundLots, revokeOrderRewards, settleRefundPass } from "@/lib/refund-entitlements";
import { cancelAtGateway, gatewayRefundedAmount, refundGatewayIssue } from "@/lib/refund-gateway";
import { RefundError, quoteRefund, type RefundMode, type RefundQuote, type RefundTerms } from "@/lib/refund-policy";

export type SubmitRefund = {
  id: string;
  orderId: string;
  mode: RefundMode;
  reason: string;
  expected: RefundQuote;
  previousAmount: number;
  unusedPassConfirmed: boolean;
  external: boolean;
  /** 결제사 원거래 조회가 안 될 때, 관리자가 가맹점 관리자 화면에서 이 주문의 취소 내역을 직접 확인했다 */
  manualConfirmed?: boolean;
};

/** 결제사 누적 취소액. 조회가 안 되면(결제 후 6개월 경과, 조회를 지원하지 않는 주문, 통신 오류) canceled가 null이다 */
export type GatewayCheck = { canceled: number; error: null } | { canceled: null; error: string };

async function checkGateway(order: Order): Promise<GatewayCheck> {
  try {
    return { canceled: await gatewayRefundedAmount(order), error: null };
  } catch (error) {
    const known = error instanceof RefundError || error instanceof FirstPayError;
    return { canceled: null, error: known ? error.message : "결제사 응답을 받지 못했어요." };
  }
}

const NO_GATEWAY_CHECK = "결제사 원거래 조회가 안 돼요. 가맹점 관리자 화면에서 이 주문의 취소 내역을 직접 확인한 뒤 확인란을 체크하세요.";

async function readOrder(id: string) {
  const [row] = await db.select().from(orders).where(eq(orders.id, id));
  if (!row) throw new RefundError("주문을 찾을 수 없어요.");
  return row;
}

/**
 * 주문의 환불 조건(남은 충전 크라운·보너스, 7일 이내 여부, 막힌 이유)과 회수할 묶음·이용권.
 * 관리자 환불과 회원의 앱 안 환불 신청(lib/refund-requests.ts)이 같은 계산을 쓴다.
 */
export async function refundTerms(order: Order, tx: Executor) {
  const lots = order.kind === "charge" && order.userId ? await refundLots(order, tx) : [];
  // 회원이 앱에서 환불을 신청해 둔 주문은 신청한 때를 기준으로 7일 이내인지 본다.
  const [requested] = await tx
    .select({ at: refundRequests.createdAt })
    .from(refundRequests)
    .where(and(eq(refundRequests.orderId, order.id), eq(refundRequests.status, "requested")))
    .limit(1);
  const [pass] =
    order.kind === "pass" && order.userId
      ? await tx
          .select()
          .from(userPasses)
          .where(and(eq(userPasses.orderId, order.id), eq(userPasses.userId, order.userId)))
          .limit(1)
      : [];
  const crowns = lots.filter((l) => l.kind !== "bonus");
  const now = Date.now();
  // 유효기간이 지난 유료 크라운(만료분). 일일 정리 전이라 남은 수량에 그대로 있어도 유효기간이 지났으면 만료분으로 센다.
  // 환불 신청 기간(충전한 날부터 5년)이 끝났으면 환불 대상이 아니다.
  const paidLot = crowns[0]?.kind === "paid" ? crowns[0] : null;
  const lotExpired = !!paidLot && +(paidLot.expiresAt ?? paidExpiresAt(paidLot.createdAt)) <= now;
  const claimOpen = !!paidLot && !paidLot.lapsedAt && +paidClaimUntil(paidLot.createdAt) > now;
  const blocked =
    order.status !== "paid"
      ? "결제 완료 주문만 새로 환불할 수 있어요."
      : (refundGatewayIssue(order) ??
        (order.userId && order.kind === "charge" && crowns.length !== 1
          ? "이전 주문의 충전 기록을 하나로 특정할 수 없어요. 주문과 원장을 개별 확인하세요."
          : order.userId && order.kind === "pass" && (!pass || pass.canceledAt)
            ? "이 주문에 연결된 이용권을 확인할 수 없어요."
            : null));
  const terms: RefundTerms = {
    kind: order.kind,
    amount: order.amount,
    refunded: order.refundedAmount,
    originalCrowns: crowns[0]?.amount ?? 0,
    crownsLeft: lotExpired ? 0 : (crowns[0]?.remaining ?? 0),
    bonusLeft: lots.filter((l) => l.kind === "bonus").reduce((sum, l) => sum + l.remaining, 0),
    withinWeek: !!order.paidAt && (requested ? +requested.at : now) <= +order.paidAt + 7 * 86_400_000,
    passStarted: order.kind === "pass" && (!pass || +pass.startsAt <= now),
    blocked,
    expiredLeft: paidLot && claimOpen ? paidLot.expiredRemaining + (lotExpired ? paidLot.remaining : 0) : 0,
  };
  return { terms, lots, pass };
}

export async function orderRefundDetails(orderId: string) {
  const [detail] = await db
    .select({ order: orders, buyer: { id: user.id, name: user.name, email: user.email } })
    .from(orders)
    .leftJoin(user, eq(user.id, orders.userId))
    .where(eq(orders.id, orderId));
  if (!detail) return null;
  const { order, buyer } = detail;
  const [{ terms }, history, requests, [fan], rewardLots] = await Promise.all([
    refundTerms(order, db),
    db.select().from(orderRefunds).where(eq(orderRefunds.orderId, orderId)).orderBy(desc(orderRefunds.createdAt)),
    // 회원이 앱에서 낸 환불 신청(최근 것부터). 열린 신청은 주문마다 하나다.
    db.select().from(refundRequests).where(eq(refundRequests.orderId, orderId)).orderBy(desc(refundRequests.createdAt)),
    // 이 결제로 지급한 보상(환불 때 revokeOrderRewards가 회수한다)
    db
      .select({
        granted: sql<number>`coalesce(sum(${starTransactions.amount}) filter (where ${starTransactions.amount} > 0), 0)::int`,
        revoked: sql<number>`coalesce(-sum(${starTransactions.amount}) filter (where ${starTransactions.amount} < 0), 0)::int`,
      })
      .from(starTransactions)
      .where(and(eq(starTransactions.orderId, orderId), eq(starTransactions.type, "fan"))),
    db
      .select({ source: pointLots.source, granted: sql<number>`sum(${pointLots.amount})::int`, left: sql<number>`sum(${pointLots.remaining})::int` })
      .from(pointLots)
      .where(eq(pointLots.rewardOrderId, orderId))
      .groupBy(pointLots.source),
  ]);
  // 환불할 수 있거나 결과를 기다리는 주문만 결제사 기록을 함께 보여 준다(조회가 안 되면 직접 확인 경로를 연다).
  const open = order.status === "paid" || history.some((r) => r.status === "pending");
  const gateway = open && !refundGatewayIssue(order) ? await checkGateway(order) : null;
  const invite = rewardLots.find((lot) => lot.source === "referral");
  const gift = rewardLots.find((lot) => lot.source === "coupon");
  const rewards = {
    fanStars: fan?.granted ?? 0, fanRevoked: fan?.revoked ?? 0,
    invite: invite?.granted ?? 0, inviteLeft: invite?.left ?? 0,
    gift: gift?.granted ?? 0, giftLeft: gift?.left ?? 0,
  };
  return { order, buyer, terms, history, requests, gateway, rewards };
}

async function finish(id: string, completed: boolean, message: string, actor: string) {
  const [owner] = await db
    .select({ userId: orders.userId })
    .from(orderRefunds)
    .innerJoin(orders, eq(orders.id, orderRefunds.orderId))
    .where(eq(orderRefunds.id, id));
  return db.transaction(async (tx) => {
    // 지갑 → 환불 요청 → 주문 순으로 잠근다. 환불 예약과 생성 실패 환불(refundPoints)도 지갑을 먼저 잠근다.
    await lockWallet(tx, owner?.userId ?? null);
    const [request] = await tx.select().from(orderRefunds).where(eq(orderRefunds.id, id)).for("update");
    if (!request || request.status !== "pending") return request;
    const [order] = await tx.select().from(orders).where(eq(orders.id, request.orderId)).for("update");
    if (order.userId !== (owner?.userId ?? null)) throw new RefundError("주문의 회원 정보가 바뀌었어요. 다시 확인하세요.");
    if (order.refundedAmount !== request.previousAmount) throw new RefundError("주문에 기록된 환불액이 변경됐어요. 대사가 필요해요.");
    const total = request.previousAmount + request.amount;
    if (completed) {
      await tx
        .update(orders)
        .set({ refundedAmount: total, status: total === order.amount ? "canceled" : "paid" })
        .where(eq(orders.id, order.id));
      // 환불 요청 중 실패한 채팅에서 같은 묶음으로 되돌아온 몫도 정산한다.
      if (order.userId && order.kind === "charge") {
        const returned = await tx.select().from(pointLots).where(eq(pointLots.orderId, order.id));
        await adjustRefundLots(
          tx,
          order,
          returned
            .filter((l) => l.remaining > 0 && (total === order.amount || l.kind === "bonus"))
            .map((l) => ({ id: l.id, kind: l.kind, take: l.remaining })),
          false,
        );
      }
      // 전액 환불로 주문이 취소되면 이 결제의 만료분도 더는 환불 대상이 아니다.
      if (total === order.amount)
        await tx.update(pointLots).set({ expiredRemaining: 0 }).where(and(eq(pointLots.orderId, order.id), gt(pointLots.expiredRemaining, 0)));
      await revokeOrderRewards(tx, order, total);
      // 회원이 앱에서 낸 환불 신청이 열려 있으면 이 환불로 처리한 것으로 닫는다.
      await tx
        .update(refundRequests)
        .set({ status: "completed", refundId: request.id, handledBy: actor, handledAt: new Date() })
        .where(and(eq(refundRequests.orderId, order.id), eq(refundRequests.status, "requested")));
      if (order.userId)
        await tx.insert(notifications).values({
          userId: order.userId,
          type: "system",
          title: "결제 환불을 처리했어요",
          body: order.orderName + " · " + request.amount.toLocaleString("ko-KR") + "원",
          href: "/store?tab=history&view=orders",
        });
    } else {
      await adjustRefundLots(tx, order, request.lots, true);
    }
    if (request.passId) {
      const [pass] = await tx.select().from(userPasses).where(eq(userPasses.id, request.passId));
      if (pass) await settleRefundPass(tx, pass, completed, new Date());
    }
    await tx.insert(adminActions).values({
      adminId: actor,
      targetType: "order",
      targetId: order.id,
      action: completed ? "결제 환불 완료" : "결제 환불 보류 해제",
      note: request.id + " · " + message.slice(0, 300),
    });
    const [updated] = await tx
      .update(orderRefunds)
      .set({ status: completed ? "completed" : "failed", result: message.slice(0, 300) })
      .where(eq(orderRefunds.id, id))
      .returning();
    return updated;
  });
}

async function notePending(id: string, message: string) {
  // 다른 관리자가 이미 대사를 마쳤으면 완료 상태를 덮어쓰지 않는다.
  const [pending] = await db
    .update(orderRefunds)
    .set({ result: message.slice(0, 300) })
    .where(and(eq(orderRefunds.id, id), eq(orderRefunds.status, "pending")))
    .returning();
  if (pending) return pending;
  return (await db.select().from(orderRefunds).where(eq(orderRefunds.id, id)))[0];
}

function sameQuote(a: RefundQuote, b: RefundQuote) {
  return a.amount === b.amount && a.fee === b.fee && a.crowns === b.crowns && a.bonus === b.bonus;
}

/** 같은 멱등키로 다른 금액을 제출하면 이전 처리를 새 환불의 성공으로 보여주지 않는다. */
function matchingRequest(request: OrderRefund, input: SubmitRefund) {
  const saved = { amount: request.amount, fee: request.fee, crowns: 0, bonus: 0 };
  for (const lot of request.lots) {
    if (lot.late) continue;
    if (lot.kind === "bonus") saved.bonus += lot.take;
    else saved.crowns += lot.take;
  }
  if (
    request.orderId !== input.orderId ||
    request.mode !== input.mode ||
    request.reason !== input.reason ||
    request.previousAmount !== input.previousAmount ||
    !sameQuote(saved, input.expected)
  ) {
    throw new RefundError("같은 요청번호에 다른 환불 내용이 기록돼 있어요. 주문을 새로고침하세요.");
  }
  return request;
}

/** 조회와 PG 호출은 DB 트랜잭션 밖에서 한다. 신규 요청에서만 한 번 송신하고, 재방문은 조회로 복구한다. */
export async function submitOrderRefund(input: SubmitRefund, actor: string): Promise<OrderRefund> {
  const [existing] = await db.select().from(orderRefunds).where(eq(orderRefunds.id, input.id));
  if (existing) return matchingRequest(existing, input);
  const original = await readOrder(input.orderId);
  if (original.status !== "paid") throw new RefundError("결제 완료 주문만 환불할 수 있어요.");
  const issue = refundGatewayIssue(original);
  if (issue) throw new RefundError(issue);
  const before = await checkGateway(original);
  // 조회가 안 되면 가맹점 관리자에서 먼저 취소한 금액과 대조할 수 없어, 관리자가 직접 확인했을 때만 진행한다(중복 환불 방지).
  if (before.canceled === null && !input.manualConfirmed) throw new RefundError(`${NO_GATEWAY_CHECK} (${before.error})`);
  const reserved = await db.transaction(async (tx) => {
    // 지갑 → 주문 순으로 잠근다. 생성 실패 환불(refundPoints)·환불 정리도 지갑을 먼저 잠그므로,
    // 이 예약이 끝나기 전에 돌아온 크라운은 예약이 커밋된 뒤 이 요청을 보고 묶인다.
    await lockWallet(tx, original.userId);
    // 유효기간이 지난 묶음을 먼저 만료분으로 옮겨, 남은 수량(일반 환불)과 만료분(90% 환불)이 섞이지 않게 한다.
    if (original.userId) await expireUserLots(tx, original.userId, new Date());
    const [order] = await tx.select().from(orders).where(eq(orders.id, input.orderId)).for("update");
    if (order.userId !== original.userId) throw new RefundError("주문의 회원 정보가 바뀌었어요. 새로고침하세요.");
    const [duplicate] = await tx.select().from(orderRefunds).where(eq(orderRefunds.id, input.id));
    if (duplicate) return { request: matchingRequest(duplicate, input), send: false };
    const [active] = await tx
      .select({ id: orderRefunds.id })
      .from(orderRefunds)
      .where(and(eq(orderRefunds.orderId, order.id), eq(orderRefunds.status, "pending")));
    if (active) throw new RefundError("처리 중인 환불이 있어요. 먼저 결제사 결과를 확인하세요.");
    const { terms, lots, pass } = await refundTerms(order, tx);
    const quote = quoteRefund(terms, input.mode, input.expected.crowns);
    if (typeof quote === "string") throw new RefundError(quote);
    if (order.refundedAmount !== input.previousAmount || !sameQuote(quote, input.expected))
      throw new RefundError("잔액이나 환불 금액이 바뀌었어요. 새로고침 후 다시 확인하세요.");
    if (input.mode === "withdrawal" && order.kind === "pass" && (terms.passStarted || !order.userId) && !input.unusedPassConfirmed) {
      throw new RefundError("시작된 이용권의 혜택 미사용 여부를 확인하세요.");
    }
    const expectedRemote = order.refundedAmount + (input.external ? quote.amount : 0);
    if (before.canceled !== null && before.canceled !== expectedRemote)
      throw new RefundError("결제사 누적 취소액은 " + before.canceled.toLocaleString("ko-KR") + "원이에요. 기존 취소 금액을 확인하세요.");
    const unlinked = lots.filter((l) => !l.orderId);
    if (unlinked.length)
      await tx
        .update(pointLots)
        .set({ orderId: order.id })
        .where(
          inArray(
            pointLots.id,
            unlinked.map((l) => l.id),
          ),
        );
    // 만료분 환불은 유료 묶음의 남은 수량이 아니라 만료분에서 뺀다(잔액에는 이미 없다). 남은 충전 보너스는 일반 환불처럼 회수한다.
    const debits = lots
      .map((l) => ({
        id: l.id,
        kind: l.kind,
        take: l.kind === "bonus" ? l.remaining : quote.crowns,
        ...(input.mode === "expired" && l.kind !== "bonus" && { expired: true }),
      }))
      .filter((l) => l.take > 0);
    const [request] = await tx
      .insert(orderRefunds)
      .values({
        id: input.id,
        orderId: order.id,
        adminId: actor,
        reason: input.reason,
        mode: input.mode,
        status: "pending",
        amount: quote.amount,
        previousAmount: order.refundedAmount,
        fee: quote.fee,
        lots: debits,
        passId: pass?.id,
      })
      .returning();
    await adjustRefundLots(tx, order, debits, false);
    if (pass) await tx.update(userPasses).set({ refundHeld: true }).where(eq(userPasses.id, pass.id));
    if (before.canceled === null) {
      await tx.insert(adminActions).values({
        adminId: actor,
        targetType: "order",
        targetId: order.id,
        action: "결제 환불 사전 대조 생략",
        note: `${request.id} · 원거래 조회 불가(${before.error.slice(0, 120)}), 관리자가 가맹점 관리자에서 취소 내역을 직접 확인`,
      });
    }
    return { request, send: true };
  });
  const { request } = reserved;
  if (!reserved.send) return request;
  if (input.external) {
    const how = before.canceled === null ? "관리자가 가맹점 관리자에서 직접 확인" : "결제사 누적 취소액과 대조";
    return finish(request.id, true, `결제사에서 이미 취소된 금액 반영(${how})`, actor);
  }
  const response = await cancelAtGateway(original, request).catch(() => ({
    state: "unknown" as const,
    message: "결제사 응답을 받지 못했어요.",
  }));
  if (response.state === "completed") return finish(request.id, true, response.message, actor);
  // 이미 취소·중복 등의 거절 응답도 실제 누적 취소 금액과 대조한 뒤 보류를 해제한다.
  const remote = await gatewayRefundedAmount(original).catch(() => null);
  if (remote === request.previousAmount + request.amount) return finish(request.id, true, "결제사 취소 내역 확인", actor);
  if (response.state === "declined" && remote === request.previousAmount) return finish(request.id, false, response.message, actor);
  return notePending(request.id, response.message || "결제사 결과 확인이 필요해요.");
}

/**
 * 결과를 모르는 환불(pending) 정리. 결제사 호출 도중 서버가 멈췄을 때에도 취소 명령을 다시 보내지 않는다.
 * - check: 결제사 누적 취소액을 조회해 취소됐으면 완료한다.
 * - release: 조회로 미취소를 확인하고 보류한 재화를 돌려준다.
 * - manual_complete / manual_release: 조회가 안 될 때만, 관리자가 가맹점 관리자에서 직접 확인한 결과로 처리한다(메모 필수).
 *   조회가 되면 조회 결과를 따르고, 관리자 판단이 조회와 다르면 거절한다.
 */
export type ReconcileDecision = "check" | "release" | "manual_complete" | "manual_release";

const RELEASE_WAIT_MS = 120_000;

export async function reconcileOrderRefund(id: string, actor: string, decision: ReconcileDecision, note = "") {
  const [request] = await db.select().from(orderRefunds).where(eq(orderRefunds.id, id));
  if (!request) throw new RefundError("환불 요청을 찾을 수 없어요.");
  if (request.status !== "pending") return request;
  const order = await readOrder(request.orderId);
  if (order.provider === "mock") return finish(id, true, "모의 결제 취소", actor);
  const manual = decision === "manual_complete" || decision === "manual_release";
  const releasing = decision === "release" || decision === "manual_release";
  const checked = await checkGateway(order);
  if (checked.canceled === null) {
    if (!manual) throw new RefundError(`결제사 원거래를 조회하지 못했어요(${checked.error}). 가맹점 관리자에서 직접 확인한 뒤 '직접 확인'으로 처리하세요.`);
    if (!note.trim()) throw new RefundError("가맹점 관리자에서 확인한 내용을 메모로 남겨 주세요.");
    if (releasing && Date.now() - +request.createdAt < RELEASE_WAIT_MS) throw new RefundError("취소 요청 후 2분이 지나면 미취소 확인을 반영할 수 있어요.");
    const what = releasing ? "미취소" : "취소 완료";
    return finish(id, !releasing, `관리자가 가맹점 관리자에서 ${what}를 직접 확인(조회 불가): ${note.trim()}`, actor);
  }
  const remote = checked.canceled;
  if (remote === request.previousAmount + request.amount) {
    if (decision === "manual_release") throw new RefundError("결제사 기록에는 이 취소가 처리돼 있어요. 보류를 풀 수 없어요.");
    return finish(id, true, "결제사 취소 내역 확인", actor);
  }
  if (remote !== request.previousAmount) throw new RefundError("결제사 누적 취소액이 요청과 달라요. 거래 내역을 확인하세요.");
  if (decision === "manual_complete") throw new RefundError("결제사 기록에는 아직 이 취소가 없어요. 완료로 처리할 수 없어요.");
  if (!releasing) return notePending(id, "결제사에서 아직 이 취소를 확인할 수 없어요.");
  if (Date.now() - +request.createdAt < RELEASE_WAIT_MS) throw new RefundError("취소 요청 후 2분이 지나면 미취소 확인을 반영할 수 있어요.");
  return finish(id, false, "관리자가 결제사 미취소를 확인하고 보류 해제", actor);
}
