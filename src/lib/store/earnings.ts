import "server-only";
import { and, asc, eq, gt, gte, inArray, isNull, lt, ne, sql } from "drizzle-orm";
import { financialEffects, lotEntries, payoutAllocations, pointLots, pointTransactions } from "@/db/schema";
import type { Executor } from "@/lib/points";

type Part = { ref: string; orderId: string | null; used: number };

/** 하루 총 적립을 먼저 확정한 뒤 묶음별로 나눠 내림 오차를 없앤다. */
export function splitStars(stars: number, parts: Part[]) {
  const total = parts.reduce((sum, p) => sum + BigInt(p.used), 0n);
  if (total <= 0n || parts.some((p) => p.used <= 0) || stars < 0) throw Error("정산 수량 불일치");
  let left = stars;
  const rows = parts.map((p) => {
    const numerator = BigInt(p.used) * BigInt(stars);
    const amount = Number(numerator / total);
    left -= amount;
    return { ...p, amount, remainder: numerator % total };
  });
  rows.sort((a, b) => (a.remainder === b.remainder ? a.ref.localeCompare(b.ref) : a.remainder > b.remainder ? -1 : 1));
  for (let n = 0; n < left; n++) rows[n].amount++;
  return rows;
}

export async function recordChatEffects(
  tx: Executor,
  credit: {
    starTx: string;
    userId: string;
    characterId: string;
    stars: number;
    paidSpent: number;
    start: Date;
    end: Date;
  },
) {
  const { userId, starTx, characterId, stars, paidSpent, start, end } = credit;
  const when = sql`coalesce(${pointTransactions.chatChargedAt},${pointTransactions.createdAt})`;
  // 예약·확정·실패의 H+U 합은 각각 사용액·사용액·0이다.
  const parts = await tx
    .select({
      ref: lotEntries.lotRef,
      orderId: lotEntries.orderId,
      used: sql<number>`sum(${lotEntries.held}+${lotEntries.usage})::int`,
    })
    .from(lotEntries)
    .innerJoin(pointTransactions, eq(lotEntries.tx, pointTransactions.id))
    .innerJoin(pointLots, eq(pointLots.id, lotEntries.lot))
    .where(
      and(
        eq(pointLots.kind, "paid"),
        eq(pointTransactions.characterId, characterId),
        ne(pointTransactions.userId, userId),
        inArray(pointTransactions.type, ["chat", "length", "refund"]),
        gte(when, start.toISOString()),
        lt(when, end.toISOString()),
      ),
    )
    .groupBy(lotEntries.lotRef, lotEntries.orderId);
  const known = parts.filter((p) => p.used > 0);
  if (parts.some((p) => p.used < 0) || known.reduce((sum, p) => sum + p.used, 0) !== paidSpent) {
    // 이행 전 거래가 섞인 날은 과거 원주문 연결을 추정하지 않는다.
    await tx.insert(financialEffects).values({
      effectKey: "chat:" + starTx,
      userId,
      kind: "legacy_chat",
      amount: stars,
      starTx,
      sourceRef: starTx,
    });
    return;
  }
  const rows = splitStars(stars, known).filter((r) => r.amount > 0);
  await tx.insert(financialEffects).values(
    rows.map((p, i) => ({
      effectKey: "chat:" + starTx + ":" + p.ref,
      userId,
      kind: "chat",
      amount: p.amount,
      orderId: p.orderId,
      sourceRef: p.ref,
      starTx: i === 0 ? starTx : null,
    })),
  );
}

/** 호출자가 제작자 지갑을 먼저 잠근다. 이미 지급·신청된 금액은 새 신청에 다시 배정하지 않는다. */
export async function allocatePayout(tx: Executor, userId: string, payout: string, stars: number, balance: number) {
  const assigned = tx
    .select({
      effect: payoutAllocations.effect,
      used: sql<number>`sum(${payoutAllocations.stars})::int`.as("allocated"),
    })
    .from(payoutAllocations)
    .where(isNull(payoutAllocations.releasedAt))
    .groupBy(payoutAllocations.effect)
    .as("assigned");
  const effects = await tx
    .select({
      id: financialEffects.id,
      left: sql<number>`${financialEffects.amount}-coalesce(${assigned.used},0)`,
    })
    .from(financialEffects)
    .leftJoin(assigned, eq(assigned.effect, financialEffects.id))
    .where(and(eq(financialEffects.userId, userId), gt(financialEffects.amount, 0)))
    .orderBy(asc(financialEffects.createdAt), asc(financialEffects.id));
  if (effects.some((e) => e.left < 0) || stars > balance) throw Error("정산 가능 잔액 불일치");
  const total = effects.reduce((sum, e) => sum + e.left, 0);
  if (total < balance) {
    // 지급 시점에 기존 지갑으로 확인되는 차액만 이월한다. 과거 지급과 작품을 임의 연결하지 않는다.
    const [opening] = await tx
      .insert(financialEffects)
      .values({
        effectKey: "opening:" + payout,
        userId,
        kind: "opening",
        amount: balance - total,
        sourceRef: payout,
      })
      .returning({ id: financialEffects.id });
    effects.push({ ...opening, left: balance - total });
  }
  let spent = Math.max(0, total - balance); // 교환 및 환불 등 지급 외 차감
  let needed = stars;
  const allocations = [];
  for (const e of effects) {
    const unavailable = Math.min(e.left, spent);
    spent -= unavailable;
    const take = Math.min(needed, e.left - unavailable);
    if (take > 0) allocations.push({ payout, effect: e.id, stars: take });
    needed -= take;
    if (!needed) break;
  }
  if (needed) throw Error("정산 배정 불일치");
  await tx.insert(payoutAllocations).values(allocations);
}
