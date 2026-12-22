import "server-only";
import { and, eq, inArray, sql } from "drizzle-orm";
import { lotEntries } from "@/db/mobile-commerce";
import type { Executor } from "@/lib/points";

export const STORE_SOURCES = ["store:apple", "store:play"] as const;
export type StoreSource = (typeof STORE_SOURCES)[number];

export function isStoreSource(value: string): value is StoreSource {
  return STORE_SOURCES.some((source) => source === value);
}

export type LotMovement = Pick<
  typeof lotEntries.$inferInsert,
  "lotRef" | "orderId" | "available" | "expired" | "held" | "usage" | "revoked" | "gap"
>;

export async function recordLots(
  tx: Executor,
  kind: "grant" | "spend" | "hold" | "commit" | "refund" | "expire" | "restore" | "adjust",
  transaction: string,
  rows: LotMovement[],
  refs: { donation?: string; charge?: string } = {},
) {
  if (!rows.length) return;
  if (kind === "refund" && refs.charge) {
    // 0041의 예약은 지갑과 point_transactions에서만 복구한다. 없는 보류를 새 원장에서 빼지 않는다.
    const [hold] = await tx.select({ id: lotEntries.id }).from(lotEntries)
      .where(and(eq(lotEntries.charge, refs.charge), eq(lotEntries.kind, "hold"))).limit(1);
    if (!hold) return;
  }
  await tx.insert(lotEntries).values(
    rows.map((row, seq) => ({
      ...row,
      ...refs,
      lot: row.lotRef,
      kind,
      seq,
      eventKey: kind + ":" + transaction,
      tx: transaction,
    })),
  );
}

/**
 * 예약 삭제 및 답변 저장과 같은 tx. 이전 버전이 만든 예약의 사용 원천을 추정하지 않는다.
 * 저장하며 일부를 돌려줬으면(잘린 답변의 길이·생각 몫) 묶음마다 남은 보류량만 사용으로 확정한다.
 */
export async function commitChatLots(tx: Executor, charge: string) {
  const rows = await tx
    .select()
    .from(lotEntries)
    .where(and(eq(lotEntries.charge, charge), inArray(lotEntries.kind, ["hold", "refund"])))
    .orderBy(lotEntries.seq);
  const returned = (lot: string) => rows.reduce((sum, r) => sum + (r.kind === "refund" && r.lotRef === lot ? r.held : 0), 0);
  await recordLots(
    tx,
    "commit",
    charge,
    rows
      .filter((r) => r.kind === "hold")
      .map((r) => ({ lotRef: r.lotRef, orderId: r.orderId, left: r.held + returned(r.lotRef) }))
      .filter((r) => r.left > 0)
      .map(({ left, ...r }) => ({ ...r, held: -left, usage: left })),
    { charge },
  );
}

/** 원충전 취소와 사용 취소가 겹치면 지갑으로 돌려주기 전에 미회수량부터 상계한다. */
export async function revokedState(tx: Executor, lot: string) {
  const [row] = await tx
    .select({
      revoked: sql<number>`coalesce(sum(${lotEntries.revoked}),0)::int`,
      gap: sql<number>`coalesce(sum(${lotEntries.gap}),0)::int`,
    })
    .from(lotEntries)
    .where(eq(lotEntries.lotRef, lot));
  if (row.gap < 0 || row.revoked < row.gap) throw Error("충전 취소 원장 불일치");
  return row;
}

export function refundTarget(quantity: number, refunded: number, won: number) {
  if (![quantity, refunded, won].every(Number.isSafeInteger) || quantity < 0 || refunded < 0 || won <= 0 || refunded > won) {
    throw Error("환불 수량을 확인해 주세요");
  }
  return Number((BigInt(quantity) * BigInt(refunded)) / BigInt(won));
}

/** 사용 기록은 유지하고 실제로 회수한 미사용량만 반전한다. 만료된 양의 저장 위치는 호출부에서 구분한다. */
export function perpetualAdjustment(remaining: number, revoked: number, gap: number, target: number) {
  if (![remaining, revoked, gap, target].every((n) => Number.isSafeInteger(n) && n >= 0) || gap > revoked) {
    throw Error("충전 묶음 수량 불일치");
  }
  const delta = target - revoked;
  const available = delta > 0 ? -Math.min(remaining, delta) : Math.max(0, -delta - gap);
  return { available, revoked: delta, gap: delta + available };
}
