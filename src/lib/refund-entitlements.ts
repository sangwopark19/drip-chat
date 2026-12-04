import "server-only";
import { RefundError } from "@/lib/refund-policy";
import { and, asc, between, eq, gte, inArray, isNull, ne, sql } from "drizzle-orm";
import { orders, pointLots, pointTransactions, user, userPasses, type Order, type OrderRefund, type UserPass } from "@/db/schema";
import type { Executor } from "@/lib/points";

type Lot = typeof pointLots.$inferSelect;

/** 과거 충전도 원장의 상품 설명과 동일 트랜잭션의 DB 생성시각으로 연결한다. 후보가 겹치면 추측하지 않는다. */
export async function refundLots(order: Order, tx: Executor): Promise<Lot[]> {
  const linked = await tx.select().from(pointLots).where(eq(pointLots.orderId, order.id)).orderBy(asc(pointLots.id));
  if (linked.length || !order.userId || !order.paidAt) return linked;
  const window = 180_000;
  const interval = (base: Date) => [new Date(+base - window), new Date(+base + window)] as const;
  const [from, to] = interval(order.paidAt);
  const evidence = await tx
    .select({ at: pointTransactions.createdAt, amount: pointTransactions.amount })
    .from(pointTransactions)
    .where(
      and(
        eq(pointTransactions.userId, order.userId),
        eq(pointTransactions.type, "charge"),
        between(pointTransactions.createdAt, from, to),
        inArray(pointTransactions.description, [order.orderName + " 충전", order.orderName + " 충전 (테스트 결제)"]),
      ),
    )
    .limit(2);
  if (evidence.length !== 1) return [];
  const [{ at, amount }] = evidence;
  const [earliest, latest] = interval(at);
  const [competing] = await tx
    .select({ id: orders.id })
    .from(orders)
    .where(
      and(
        eq(orders.userId, order.userId),
        ne(orders.id, order.id),
        eq(orders.kind, "charge"),
        between(orders.paidAt, earliest, latest),
        eq(orders.orderName, order.orderName),
      ),
    )
    .limit(1);
  if (competing) return [];
  const group = await tx
    .select()
    .from(pointLots)
    .where(and(eq(pointLots.userId, order.userId), eq(pointLots.source, "charge"), eq(pointLots.createdAt, at)))
    .orderBy(asc(pointLots.id));
  const principal = group.filter((l) => l.kind === "paid" || l.kind === "dev");
  if (
    group.some((l) => l.orderId !== null) ||
    principal.length !== 1 ||
    principal[0].amount !== amount ||
    group.filter((l) => l.kind === "bonus").reduce((sum, l) => sum + l.amount, 0) !== order.bonusAmount
  )
    return [];
  return group;
}

export async function lockWallet(tx: Executor, id: string | null) {
  if (id) await tx.select({ id: user.id }).from(user).where(eq(user.id, id)).for("update");
}

/** 호출자는 사용자 행을 잠근다. 실제로 해당 주문에서 지급한 묶음만 조정한다. */
export async function adjustRefundLots(tx: Executor, order: Order, lots: OrderRefund["lots"], restore: boolean) {
  if (!lots.length || !order.userId) return;
  let total = 0;
  let bonus = 0;
  for (const lot of lots) {
    const delta = restore ? lot.take : -lot.take;
    const [changed] = await tx
      .update(pointLots)
      .set({ remaining: sql`${pointLots.remaining} + ${delta}` })
      .where(
        and(
          eq(pointLots.id, lot.id),
          eq(pointLots.userId, order.userId),
          eq(pointLots.orderId, order.id),
          restore ? undefined : gte(pointLots.remaining, lot.take),
        ),
      )
      .returning({ id: pointLots.id });
    if (!changed) throw new RefundError("충전 내역이 달라졌어요. 환불 금액을 다시 확인하세요.");
    total += delta;
    if (lot.kind !== "paid") bonus += delta;
  }
  const [wallet] = await tx
    .update(user)
    .set({ points: sql`${user.points} + ${total}` })
    .where(eq(user.id, order.userId))
    .returning({ balance: user.points });
  await tx.insert(pointTransactions).values({
    userId: order.userId,
    type: restore ? "order_refund_release" : "order_refund",
    amount: total,
    bonusAmount: bonus,
    balanceAfter: wallet.balance,
    // 내역 화면은 종류 이름(결제 환불 회수·환불 보류 해제) 뒤에 이 설명을 붙인다. 주문은 상품명으로 알아보게 한다.
    description: order.orderName,
  });
}

export async function settleRefundPass(tx: Executor, pass: UserPass, completed: boolean, now: Date) {
  await tx
    .update(userPasses)
    .set({ refundHeld: false, ...(completed && { canceledAt: now }) })
    .where(eq(userPasses.id, pass.id));
  if (!completed) return;
  const removed = +pass.expiresAt - Math.max(+now, +pass.startsAt);
  if (removed <= 0) return;
  const queued = await tx
    .select()
    .from(userPasses)
    .where(
      and(
        eq(userPasses.userId, pass.userId),
        eq(userPasses.kind, pass.kind),
        isNull(userPasses.canceledAt),
        gte(userPasses.startsAt, pass.expiresAt),
      ),
    )
    .orderBy(asc(userPasses.startsAt));
  let nextStart = +pass.expiresAt;
  for (const next of queued) {
    if (+next.startsAt !== nextStart) break;
    await tx
      .update(userPasses)
      .set({ startsAt: new Date(+next.startsAt - removed), expiresAt: new Date(+next.expiresAt - removed) })
      .where(eq(userPasses.id, next.id));
    nextStart = +next.expiresAt;
  }
}
