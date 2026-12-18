import "server-only";
import { and, eq, gt, lte, sql } from "drizzle-orm";
import { financialEffects, referrals, starTransactions, user, type Order } from "@/db/schema";
import { FAN_REWARD_RATE } from "@/lib/config";
import type { Executor } from "@/lib/points";
import { claimReferral } from "@/lib/referrals";
import { revokeUnusedRewards } from "@/lib/refund-entitlements";

// 친구 초대 보너스는 그대로 처리한다. 팬 유입 적립은 변경 전 주문의 최초 승인과 기지급분의 조정만 허용한다.
export async function settleStoreReferral(
  tx: Executor,
  order: Order,
  event: string,
  legacyFanAward: boolean,
  at: Date,
  refunded: number,
) {
  if (!order.userId) throw Error("store_unavailable");
  const first = order.status === "pending";
  if (first) await claimReferral(tx, order.userId, order.id, at);
  if (refunded === order.amount && order.refundedAmount !== refunded) await revokeUnusedRewards(tx, order);
  if (first && !legacyFanAward) return;
  if (first) {
    const [owner] = await tx
      .select({ id: referrals.referrerId })
      .from(referrals)
      .where(and(eq(referrals.refereeId, order.userId), gt(referrals.fanUntil, at), lte(referrals.rewardedAt, at)));
    if (!owner) return;
    const base = Math.floor(order.amount * FAN_REWARD_RATE);
    if (base <= 0) return;
    await record(tx, order.id, owner.id, event, "store_fan", base);
  }
  const [row] = await tx
    .select({
      uid: financialEffects.userId,
      base: sql<number>`max(${financialEffects.amount}) filter(where ${financialEffects.kind}='store_fan')::integer`,
      current: sql<number>`sum(${financialEffects.amount})::integer`,
    })
    .from(financialEffects)
    .where(
      and(eq(financialEffects.orderId, order.id), sql`${financialEffects.kind} in ('store_fan','store_fan_adjust')`),
    )
    .groupBy(financialEffects.userId);
  if (!row?.uid || !row.base) return;
  const next = row.base - Math.floor((row.base * refunded) / order.amount);
  if (row.current !== next) await record(tx, order.id, row.uid, event, "store_fan_adjust", next - row.current);
}

async function record(tx: Executor, orderId: string, userId: string, event: string, kind: string, amount: number) {
  const [owner] = await tx
    .update(user)
    .set({ stars: sql`${user.stars}+${amount}` })
    .where(eq(user.id, userId))
    .returning({ stars: user.stars });
  if (!owner) throw Error("store_unavailable");
  const [entry] = await tx
    .insert(starTransactions)
    .values({
      userId,
      amount,
      type: "fan",
      balanceAfter: owner.stars,
      orderId,
      description: kind === "store_fan" ? "스토어 결제 팬 유입 보상" : "스토어 환불 정산 조정",
    })
    .returning({ id: starTransactions.id });
  await tx.insert(financialEffects).values({
    userId,
    orderId,
    amount,
    kind,
    starTx: entry.id,
    sourceRef: event,
    effectKey: kind + ":" + (kind === "store_fan" ? orderId : event),
  });
}
