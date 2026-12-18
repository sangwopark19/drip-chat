import "server-only";
import { recordLots } from "@/lib/store/ledger";
import { storeOrders } from "@/db/mobile-commerce";
import { RefundError } from "@/lib/refund-policy";
import { and, asc, between, eq, gt, gte, inArray, isNull, ne, sql } from "drizzle-orm";
import {
  orders,
  pointLots,
  pointTransactions,
  starTransactions,
  user,
  userPasses,
  type Order,
  type OrderRefund,
  type UserPass,
} from "@/db/schema";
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

/**
 * 호출자는 사용자 행을 잠근다. 실제로 해당 주문에서 지급한 묶음만 조정한다.
 * expired 몫(유효기간이 지난 유료 크라운)은 만료분에서 빼고 되돌린다. 잔액에는 만료 때 이미 빠져 있어 지갑 합계와 원장은 건드리지 않는다.
 */
export async function adjustRefundLots(tx: Executor, order: Order, lots: OrderRefund["lots"], restore: boolean) {
  if (!lots.length || !order.userId) return;
  let total = 0;
  let bonus = 0;
  for (const lot of lots) {
    const delta = restore ? lot.take : -lot.take;
    const column = lot.expired ? pointLots.expiredRemaining : pointLots.remaining;
    const [changed] = await tx
      .update(pointLots)
      .set(lot.expired ? { expiredRemaining: sql`${column} + ${delta}` } : { remaining: sql`${column} + ${delta}` })
      .where(
        and(
          eq(pointLots.id, lot.id),
          eq(pointLots.userId, order.userId),
          eq(pointLots.orderId, order.id),
          restore ? undefined : gte(column, lot.take),
          // 환불 신청 기간이 끝나 소멸한 만료분은 환불하지 않는다.
          lot.expired && !restore ? isNull(pointLots.lapsedAt) : undefined,
        ),
      )
      .returning({ id: pointLots.id });
    if (!changed) throw new RefundError("충전 내역이 달라졌어요. 환불 금액을 다시 확인하세요.");
    if (lot.expired) continue;
    total += delta;
    if (lot.kind !== "paid") bonus += delta;
  }
  if (!total) return;
  const [wallet] = await tx
    .update(user)
    .set({ points: sql`${user.points} + ${total}` })
    .where(eq(user.id, order.userId))
    .returning({ balance: user.points });
  const [entry] = await tx.insert(pointTransactions).values({
    userId: order.userId,
    type: restore ? "order_refund_release" : "order_refund",
    amount: total,
    bonusAmount: bonus,
    balanceAfter: wallet.balance,
    // 내역 화면은 종류 이름(결제 환불 회수·환불 보류 해제) 뒤에 이 설명을 붙인다. 주문은 상품명으로 알아보게 한다.
    description: order.orderName,
  }).returning({ id: pointTransactions.id });
  await recordLots(tx, "adjust", entry.id, lots.map(lot => {
    const delta = restore ? lot.take : -lot.take;
    return { lotRef: lot.id, orderId: order.id, available: lot.expired ? 0 : delta,
      expired: lot.expired ? delta : 0, revoked: -delta };
  }));
}

/**
 * 결제 환불이 끝날 때 그 결제로 지급한 보상을 되돌린다(호출자는 주문자 지갑을 잠근 상태).
 * - 추천 제작자의 팬 유입 플로린: 누적 환불액 비율만큼. 이미 교환·정산해 모자라면 잔액이 음수가 되고, 이후 적립에서 메워질 때까지 교환·정산을 못 한다.
 * - 친구 초대 첫 결제 보상(양쪽 크라운)과 충전 2배 선물: 전액 환불일 때 남은 만큼. 이미 쓴 보너스는 현금 가치가 없어 되돌리지 않는다.
 */
export async function revokeOrderRewards(tx: Executor, order: Order, refunded: number) {
  const fans = await tx
    .select({
      userId: starTransactions.userId,
      granted: sql<number>`coalesce(sum(${starTransactions.amount}) filter (where ${starTransactions.amount} > 0), 0)::int`,
      revoked: sql<number>`coalesce(-sum(${starTransactions.amount}) filter (where ${starTransactions.amount} < 0), 0)::int`,
    })
    .from(starTransactions)
    .where(and(eq(starTransactions.orderId, order.id), eq(starTransactions.type, "fan")))
    .groupBy(starTransactions.userId)
    .orderBy(asc(starTransactions.userId));
  for (const fan of fans) {
    const take = Math.floor((fan.granted * refunded) / order.amount) - fan.revoked;
    if (take <= 0) continue;
    const [row] = await tx
      .update(user)
      .set({ stars: sql`${user.stars} - ${take}` })
      .where(eq(user.id, fan.userId))
      .returning({ stars: user.stars });
    if (!row) continue;
    await tx.insert(starTransactions).values({
      userId: fan.userId,
      amount: -take,
      balanceAfter: row.stars,
      type: "fan",
      orderId: order.id,
      description: `결제 환불로 팬 유입 보상 회수 (${order.id.slice(-6)})`,
    });
  }
  if (refunded === order.amount) await revokeUnusedRewards(tx, order);
}

export async function revokeUnusedRewards(tx: Executor, order: Order) {
  // 차감·만료 정리와 같은 순서(지갑 → 묶음)로 잠근다.
  const owners = await tx
    .selectDistinct({ userId: pointLots.userId })
    .from(pointLots)
    .where(and(eq(pointLots.rewardOrderId, order.id), gt(pointLots.remaining, 0)))
    .orderBy(asc(pointLots.userId));
  for (const owner of owners) {
    await lockWallet(tx, owner.userId);
    const lots = await tx
      .select({ id: pointLots.id, remaining: pointLots.remaining, source: pointLots.source })
      .from(pointLots)
      .where(and(eq(pointLots.rewardOrderId, order.id), eq(pointLots.userId, owner.userId), gt(pointLots.remaining, 0)))
      .for("update");
    const take = lots.reduce((sum, l) => sum + l.remaining, 0);
    if (!take) continue;
    await tx.update(pointLots).set({ remaining: 0 }).where(inArray(pointLots.id, lots.map((l) => l.id)));
    const [wallet] = await tx
      .update(user)
      .set({ points: sql`${user.points} - ${take}` })
      .where(eq(user.id, owner.userId))
      .returning({ balance: user.points });
    await tx.insert(pointTransactions).values({
      userId: owner.userId,
      type: "order_refund",
      amount: -take,
      bonusAmount: -take,
      balanceAfter: wallet.balance,
      description: [
        ...(lots.some((lot) => lot.source === "coupon") ? ["충전 2배 선물"] : []),
        ...(lots.some((lot) => lot.source !== "coupon") ? ["친구 초대 보상"] : []),
        order.orderName,
      ].join(" · "),
    });
  }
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
    if (next.orderId) {
      const [fixed] = await tx.select({ id: storeOrders.orderId }).from(storeOrders)
        .where(and(eq(storeOrders.orderId, next.orderId), eq(storeOrders.store, "play")));
      if (fixed) break;
    }
    await tx
      .update(userPasses)
      .set({ startsAt: new Date(+next.startsAt - removed), expiresAt: new Date(+next.expiresAt - removed) })
      .where(eq(userPasses.id, next.id));
    nextStart = +next.expiresAt;
  }
}
