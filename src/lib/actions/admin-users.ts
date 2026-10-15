"use server";

import { eq } from "drizzle-orm";
import { refresh } from "next/cache";
import { z } from "zod";
import { db } from "@/db";
import { session, user } from "@/db/schema";
import { CREATOR_GRADES, gradeInfo, grantStars, InsufficientStarsError, spendStars } from "@/lib/creator";
import { POINT_NAME, STAR_NAME } from "@/lib/config";
import { notify } from "@/lib/notifications";
import { grantPoints, InsufficientPointsError, spendPoints } from "@/lib/points";
import { suspendAccount } from "./admin-core";
import { currentAdmin, firstIssue, NOT_ADMIN } from "./admin-guard";
import { fail, ok, type ActionResult } from "./result";

const userId = z.string().trim().min(1).max(100);
const reason = z.string().trim().min(1, "사유를 입력하세요").max(100, "사유는 100자 이하로 입력하세요");

async function userExists(id: string) {
  const [row] = await db.select({ id: user.id, name: user.name, role: user.role }).from(user).where(eq(user.id, id));
  return row ?? null;
}

// ── 드립 ────────────────────────────────────────────────────────────────

const pointSchema = z.object({
  userId,
  direction: z.enum(["grant", "revoke"]),
  kind: z.enum(["paid", "bonus"]),
  amount: z.number().int("정수로 입력하세요").min(1, "1 이상 입력하세요").max(10_000_000, "한 번에 1,000만까지 처리할 수 있어요"),
  /** 보너스 지급 유효기간(일). null이면 만료 없음 */
  expiresInDays: z.number().int().min(1).max(3650).nullable(),
  reason,
});

export async function adjustUserPoints(input: z.input<typeof pointSchema>): Promise<ActionResult<{ balance: number }>> {
  if (!(await currentAdmin())) return fail(NOT_ADMIN);
  const parsed = pointSchema.safeParse(input);
  if (!parsed.success) return fail(firstIssue(parsed.error));
  const { direction, kind, amount, expiresInDays, reason: why } = parsed.data;
  if (!(await userExists(parsed.data.userId))) return fail("사용자를 찾을 수 없어요");

  const kindLabel = kind === "paid" ? "유료" : "보너스";
  let balance: number;
  try {
    if (direction === "grant") {
      balance = await grantPoints(parsed.data.userId, amount, "admin", `운영자 지급(${kindLabel}): ${why}`, {
        kind,
        expiresInDays: kind === "bonus" ? expiresInDays : null,
      });
    } else {
      const spent = await spendPoints(parsed.data.userId, amount, "admin", `운영자 회수(${kindLabel}): ${why}`, {
        paidOnly: kind === "paid",
        bonusOnly: kind === "bonus",
      });
      balance = spent.balance;
    }
  } catch (err) {
    if (err instanceof InsufficientPointsError) {
      return fail(`회수할 ${kindLabel} ${POINT_NAME}이 부족해요 (보유 ${err.balance.toLocaleString()})`);
    }
    return fail(err instanceof Error ? err.message : "처리하지 못했어요");
  }

  await notify(
    parsed.data.userId,
    direction === "grant"
      ? { type: "reward", title: `${amount.toLocaleString()} ${POINT_NAME}이 지급되었어요`, body: why, href: "/points" }
      : { type: "system", title: `${amount.toLocaleString()} ${POINT_NAME}이 회수되었어요`, body: why, href: "/points" },
  );
  refresh();
  return ok({ balance });
}

// ── 스타 ────────────────────────────────────────────────────────────────

const starSchema = z.object({
  userId,
  direction: z.enum(["grant", "revoke"]),
  amount: z.number().int("정수로 입력하세요").min(1, "1 이상 입력하세요").max(100_000_000),
  reason,
});

export async function adjustUserStars(input: z.input<typeof starSchema>): Promise<ActionResult> {
  if (!(await currentAdmin())) return fail(NOT_ADMIN);
  const parsed = starSchema.safeParse(input);
  if (!parsed.success) return fail(firstIssue(parsed.error));
  const { direction, amount, reason: why } = parsed.data;
  if (!(await userExists(parsed.data.userId))) return fail("사용자를 찾을 수 없어요");
  try {
    if (direction === "grant") await grantStars(parsed.data.userId, amount, "admin", `운영자 지급: ${why}`);
    else await spendStars(parsed.data.userId, amount, "admin", `운영자 회수: ${why}`);
  } catch (err) {
    if (err instanceof InsufficientStarsError) return fail(`회수할 ${STAR_NAME}가 부족해요`);
    return fail(err instanceof Error ? err.message : "처리하지 못했어요");
  }
  await notify(parsed.data.userId, {
    type: direction === "grant" ? "reward" : "system",
    title: `${amount.toLocaleString()} ${STAR_NAME}가 ${direction === "grant" ? "지급" : "회수"}되었어요`,
    body: why,
    href: "/creator-club",
  });
  refresh();
  return ok(undefined);
}

// ── 역할·등급 ───────────────────────────────────────────────────────────

export async function setUserRole(targetId: string, role: "user" | "admin"): Promise<ActionResult> {
  const admin = await currentAdmin();
  if (!admin) return fail(NOT_ADMIN);
  const parsed = z.object({ targetId: userId, role: z.enum(["user", "admin"]) }).safeParse({ targetId, role });
  if (!parsed.success) return fail("잘못된 요청입니다");
  if (parsed.data.targetId === admin.id && parsed.data.role !== "admin") return fail("본인의 관리자 권한은 해제할 수 없어요");
  const [row] = await db
    .update(user)
    .set({ role: parsed.data.role })
    .where(eq(user.id, parsed.data.targetId))
    .returning({ id: user.id });
  if (!row) return fail("사용자를 찾을 수 없어요");
  refresh();
  return ok(undefined);
}

const gradeIds = CREATOR_GRADES.map((g) => g.id) as [string, ...string[]];

export async function setCreatorGrade(targetId: string, grade: string): Promise<ActionResult> {
  if (!(await currentAdmin())) return fail(NOT_ADMIN);
  const parsed = z.object({ targetId: userId, grade: z.enum(gradeIds) }).safeParse({ targetId, grade });
  if (!parsed.success) return fail("잘못된 등급입니다");
  const [row] = await db
    .update(user)
    .set({ creatorGrade: parsed.data.grade })
    .where(eq(user.id, parsed.data.targetId))
    .returning({ id: user.id });
  if (!row) return fail("사용자를 찾을 수 없어요");
  if (parsed.data.grade !== "none") {
    await notify(parsed.data.targetId, {
      type: "reward",
      title: `${gradeInfo(parsed.data.grade).label} 크리에이터로 지정되었어요`,
      body: "크리에이터 클럽에서 등급 혜택을 확인해 보세요.",
      href: "/creator-club",
    });
  }
  refresh();
  return ok(undefined);
}

// ── 이용 정지 ───────────────────────────────────────────────────────────

export async function suspendUser(targetId: string, days: number, why: string): Promise<ActionResult<{ until: Date }>> {
  const admin = await currentAdmin();
  if (!admin) return fail(NOT_ADMIN);
  const result = await suspendAccount(admin.id, { targetId, days, reason: why });
  if (result.ok) refresh();
  return result;
}

export async function unsuspendUser(targetId: string): Promise<ActionResult> {
  if (!(await currentAdmin())) return fail(NOT_ADMIN);
  if (!userId.safeParse(targetId).success) return fail("잘못된 요청입니다");
  const [row] = await db
    .update(user)
    .set({ suspendedUntil: null, suspendReason: "" })
    .where(eq(user.id, targetId))
    .returning({ id: user.id });
  if (!row) return fail("사용자를 찾을 수 없어요");
  await notify(targetId, { type: "system", title: "이용 정지가 해제되었어요", body: "다시 모든 기능을 이용할 수 있어요." });
  refresh();
  return ok(undefined);
}

/** 모든 기기에서 로그아웃 */
export async function revokeUserSessions(targetId: string): Promise<ActionResult<{ count: number }>> {
  if (!(await currentAdmin())) return fail(NOT_ADMIN);
  if (!userId.safeParse(targetId).success) return fail("잘못된 요청입니다");
  const removed = await db.delete(session).where(eq(session.userId, targetId)).returning({ id: session.id });
  refresh();
  return ok({ count: removed.length });
}
