import "server-only";
import { and, asc, eq, gt, isNull, sql } from "drizzle-orm";
import { storeOrders } from "@/db/mobile-commerce";
import { pointLots, pointTransactions, user, userPasses } from "@/db/schema";
import { grantPoints, type Executor } from "@/lib/points";
import { settleRefundPass } from "@/lib/refund-entitlements";
import { perpetualAdjustment, recordLots, refundTarget, revokedState, type LotMovement } from "./ledger";

type Snapshot = typeof storeOrders.$inferSelect;

export async function grantCrowns(tx: Executor, uid: string, order: Snapshot) {
  for (const kind of ["paid", "bonus"] as const) {
    if (order[kind] <= 0) continue;
    await grantPoints(
      uid,
      order[kind],
      "charge",
      "스토어 충전",
      {
        kind,
        orderId: order.orderId,
        storeOrigin: order.store === "play" ? "store:play" : "store:apple",
      },
      tx,
    );
  }
}

/** 스토어가 확정한 누적액으로 원주문 묶음만 조정한다. 지갑과 주문 잠금 뒤에 부른다. */
export async function adjustCrowns(tx: Executor, uid: string, order: Snapshot, refunded: number) {
  const lots = await tx
    .select()
    .from(pointLots)
    .where(and(eq(pointLots.userId, uid), eq(pointLots.orderId, order.orderId)))
    .orderBy(asc(pointLots.id))
    .for("update");
  if (lots.length !== (order.bonus ? 2 : 1) || !lots.some((l) => l.kind === "paid")) throw Error("store_lots");
  const movements: LotMovement[] = [];
  let amount = 0;
  let bonusAmount = 0;
  let unitsDelta = 0;
  for (const lot of lots) {
    if (
      (lot.kind !== "paid" && lot.kind !== "bonus") ||
      lot.source !== "store:" + order.store ||
      lot.amount !== order[lot.kind] ||
      lot.expiresAt ||
      lot.expiredRemaining ||
      lot.lapsedAt
    )
      throw Error("store_lots");
    const { revoked, gap } = await revokedState(tx, lot.id);
    const target = lot.kind === "paid" ? refundTarget(lot.amount, refunded, order.won) : refunded ? lot.amount : 0;
    const delta = perpetualAdjustment(lot.remaining, revoked, gap, target);
    if (!delta.revoked) continue;
    const remaining = lot.remaining + delta.available;
    if (remaining < 0 || remaining > lot.amount) throw Error("store_lots");
    if (delta.available) await tx.update(pointLots).set({ remaining }).where(eq(pointLots.id, lot.id));
    amount += delta.available;
    if (lot.kind === "bonus") bonusAmount += delta.available;
    else unitsDelta = delta.revoked;
    movements.push({ lotRef: lot.id, orderId: order.orderId, ...delta });
  }
  if (movements.length) {
    const [wallet] = await tx
      .update(user)
      .set({ points: sql`${user.points} + ${amount}` })
      .where(eq(user.id, uid))
      .returning({ balanceAfter: user.points });
    // 사용과 취소가 모두 겹쳐 잔액 변동이 0이어도 원거래를 참조하는 취소 이력을 보존한다.
    const [entry] = await tx
      .insert(pointTransactions)
      .values({
        userId: uid,
        amount,
        bonusAmount,
        balanceAfter: wallet.balanceAfter,
        type: movements[0].revoked! > 0 ? "order_refund" : "order_refund_release",
        description: "스토어 충전 조정",
      })
      .returning({ id: pointTransactions.id });
    await recordLots(tx, "adjust", entry.id, movements);
  }
  return unitsDelta;
}

export function remainingMemory(tx: Executor, uid: string, now: Date) {
  return tx
    .select()
    .from(userPasses)
    .where(
      and(
        eq(userPasses.userId, uid),
        eq(userPasses.kind, "memory_plus"),
        gt(userPasses.expiresAt, now),
        isNull(userPasses.canceledAt),
      ),
    )
    .orderBy(asc(userPasses.startsAt), asc(userPasses.id))
    .for("update");
}

/** Play 대여 기간은 움직이지 않는다. 지연 승인 중 생긴 겹침은 기존 이용권의 잔여 시간만큼 뒤에 붙인다. */
export async function grantMemory(tx: Executor, uid: string, order: Snapshot, purchasedAt: Date, now: Date) {
  const play = order.store === "play";
  const existing = await remainingMemory(tx, uid, now);
  const startsAt = play ? purchasedAt : new Date(Math.max(+now, ...existing.map((pass) => +pass.expiresAt)));
  const expiresAt = new Date(+startsAt + order.durationSeconds * 1000);
  if (play) {
    // 실제 대여가 먼저 끝나거나 기존 고정 기간·보류와 충돌하면 지급을 추정하지 않는다.
    if (+purchasedAt > +now || +now - +purchasedAt > 60_000) return false;
    let end = +expiresAt;
    const changes = [];
    for (const pass of existing) {
      if (+pass.startsAt >= end) break;
      if (pass.refundHeld) return false;
      if (pass.orderId) {
        const [fixed] = await tx
          .select()
          .from(storeOrders)
          .where(and(eq(storeOrders.orderId, pass.orderId), eq(storeOrders.store, "play")));
        if (fixed) return false;
      }
      const left = +pass.expiresAt - Math.max(+pass.startsAt, +purchasedAt);
      changes.push({ id: pass.id, startsAt: new Date(end), expiresAt: new Date(end + left) });
      end += left;
    }
    for (const { id, ...times } of changes) await tx.update(userPasses).set(times).where(eq(userPasses.id, id));
  }
  await tx.insert(userPasses).values({
    userId: uid,
    orderId: order.orderId,
    productId: "memory-plus-30",
    kind: "memory_plus",
    startsAt,
    expiresAt,
  });
  return true;
}

export async function cancelMemory(tx: Executor, uid: string, order: Snapshot, now: Date) {
  const [pass] = await tx
    .select()
    .from(userPasses)
    .where(and(eq(userPasses.userId, uid), eq(userPasses.orderId, order.orderId), isNull(userPasses.canceledAt)))
    .for("update");
  if (!pass) throw Error("store_pass");
  await settleRefundPass(tx, pass, true, now);
}
