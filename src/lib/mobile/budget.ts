import "server-only";
import { and, eq, isNull, sql } from "drizzle-orm";
import { db } from "@/db";
import { aiCalls, aiBudgets } from "@/db/mobile-runtime";
import { kstDay, type Executor } from "@/lib/points";

export const caps = { trial: 30_000_000_000, inspection: 10_000_000_000 };
type Pool = keyof typeof caps;
type Quote = {
  key: string;
  pool: Pool;
  kind: "check" | "chat" | "image" | "voice" | "memory";
  generation: string;
  upper: number;
};
const monthly = (pool: string, month: string) => and(eq(aiBudgets.pool, pool), eq(aiBudgets.month, month));

// 송신하기 직전만 예약한다. 응답 유실은 미결로 남겨 중복 비용을 막는다.
export async function reserveCall(quote: Quote, now = new Date(), source: Executor = db) {
  const { pool, kind, upper } = quote;
  if (!Number.isSafeInteger(upper) || upper < 0 || (pool === "inspection" && kind !== "check")) return false;
  const month = kstDay(now).slice(0, 7) + "-01";
  return source.transaction(async (tx) => {
    await tx.insert(aiBudgets).values({ pool, month, limit: caps[pool] }).onConflictDoNothing();
    const [row] = await tx.select().from(aiBudgets).where(monthly(pool, month)).for("update");
    const total = row.reserved + row.used + upper;
    if (row.stopped || total > Math.min(row.limit, caps[pool])) return false;
    const [call] = await tx
      .insert(aiCalls)
      .values({ ...quote, month })
      .onConflictDoNothing()
      .returning({ key: aiCalls.key });
    if (!call) return false;
    await tx
      .update(aiBudgets)
      .set({ reserved: row.reserved + upper, warned: row.warned || total >= Math.min(row.limit, caps[pool]) * 0.8 })
      .where(monthly(pool, month));
    return true;
  });
}

export async function settleCall(key: string, actual: number, source: Executor = db) {
  if (!Number.isSafeInteger(actual) || actual < 0) throw Error("invalid_input");
  return source.transaction(async (tx) => {
    const [call] = await tx
      .update(aiCalls)
      .set({ actual })
      .where(and(eq(aiCalls.key, key), isNull(aiCalls.actual)))
      .returning();
    if (!call) return false;
    await tx
      .update(aiBudgets)
      .set({
        reserved: sql`${aiBudgets.reserved}-${call.upper}`,
        used: sql`${aiBudgets.used}+${actual}`,
        ...(actual > call.upper ? { stopped: true, warned: true } : {}),
      })
      .where(monthly(call.pool, call.month));
    return true;
  });
}
