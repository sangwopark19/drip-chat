import { and, eq, gte, sql } from "drizzle-orm";
import { db } from "@/db";
import { pointTransactions, user } from "@/db/schema";

export type PointTxType = "signup" | "checkin" | "charge" | "chat" | "refund" | "admin" | "generate";

export class InsufficientPointsError extends Error {
  constructor(
    public readonly required: number,
    public readonly balance: number,
  ) {
    super("포인트가 부족합니다");
  }
}

/** 포인트를 적립하고 거래 내역을 남긴다. */
export async function grantPoints(userId: string, amount: number, type: PointTxType, description = "") {
  if (amount <= 0) return getBalance(userId);
  const [row] = await db
    .update(user)
    .set({ points: sql`${user.points} + ${amount}` })
    .where(eq(user.id, userId))
    .returning({ points: user.points });
  if (!row) throw new Error("사용자를 찾을 수 없습니다");
  await db.insert(pointTransactions).values({ userId, amount, balanceAfter: row.points, type, description });
  return row.points;
}

/** 잔액이 충분할 때만 원자적으로 차감한다. 부족하면 InsufficientPointsError. */
export async function spendPoints(userId: string, amount: number, type: PointTxType, description = "") {
  if (amount <= 0) return getBalance(userId);
  const [row] = await db
    .update(user)
    .set({ points: sql`${user.points} - ${amount}` })
    .where(and(eq(user.id, userId), gte(user.points, amount)))
    .returning({ points: user.points });
  if (!row) throw new InsufficientPointsError(amount, await getBalance(userId));
  await db.insert(pointTransactions).values({ userId, amount: -amount, balanceAfter: row.points, type, description });
  return row.points;
}

export async function getBalance(userId: string) {
  const [row] = await db.select({ points: user.points }).from(user).where(eq(user.id, userId));
  return row?.points ?? 0;
}

/** KST 기준 날짜 문자열 */
export function kstDay(date = new Date()) {
  return new Date(date.getTime() + 9 * 60 * 60 * 1000).toISOString().slice(0, 10);
}
