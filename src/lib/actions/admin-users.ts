"use server";

import { and, eq, inArray, ne, or, sql } from "drizzle-orm";
import { refresh } from "next/cache";
import { z } from "zod";
import { db } from "@/db";
import { revokeMobileSessions } from "@/lib/mobile/auth/session";
import { session, user } from "@/db/schema";
import { isTestGrantReason, TEST_GRANT_ERROR } from "@/lib/admin-point-grant";
import { CREATOR_GRADES, gradeInfo, grantStars, InsufficientStarsError, spendStars } from "@/lib/creator";
import { FOUNDING_NAME, POINT_NAME, STAR_NAME } from "@/lib/config";
import { FOUNDING_BONUS_RATE } from "@/lib/creator-rates";
import { notify } from "@/lib/notifications";
import { BULK_GRANT_MAX, parseRecipients } from "@/lib/bulk-recipients";
import { grantPromotionRewards } from "@/lib/club";
import { recountLikesBy } from "@/lib/like-counts";
import { CLUB_TIERS, tierIndex, tierInfo, type ClubTierId } from "@/lib/club-tiers";
import { extendPaidLots } from "@/lib/paid-crowns";
import { expiryDayLabel } from "@/lib/paid-expiry";
import { realPaymentsOpen } from "@/lib/payments";
import { grantPoints, InsufficientPointsError, LOT_KIND_LABEL, spendPoints } from "@/lib/points";
import { suspendAccount, type Suspended } from "./admin-core";
import { currentAdmin, firstIssue, logAdminAction, NOT_ADMIN } from "./admin-guard";
import { fail, ok, type ActionResult } from "./result";

const userId = z.string().trim().min(1).max(100);
const reason = z.string().trim().min(1, "사유를 입력하세요").max(100, "사유는 100자 이하로 입력하세요");

async function userExists(id: string) {
  const [row] = await db.select({ id: user.id, name: user.name, role: user.role }).from(user).where(eq(user.id, id));
  return row ?? null;
}

// ── 드립 ────────────────────────────────────────────────────────────────

/** 확인창을 거치지 않은 요청과 확인값을 직접 보낸 테스트 지급도 차단한다. 유료 회수는 별도다. */
function paidGrantError(reason: string, confirmed?: boolean) {
  if (!realPaymentsOpen()) return `실결제가 열리기 전에는 유료 ${POINT_NAME}을 지급할 수 없어요. 개발용이나 보너스로 지급하세요`;
  if (isTestGrantReason(reason)) return TEST_GRANT_ERROR;
  if (!confirmed) return "유료 지급 전 실제 결제 내역과 지급 수량을 확인하세요";
}

const pointSchema = z.object({
  userId,
  direction: z.enum(["grant", "revoke"]),
  kind: z.enum(["paid", "bonus", "dev"]),
  paidConfirmed: z.boolean().optional(),
  amount: z.number().int("정수로 입력하세요").min(1, "1 이상 입력하세요").max(10_000_000, "한 번에 1,000만까지 처리할 수 있어요"),
  /** 보너스·개발용 지급 유효기간(일). null이면 만료 없음 */
  expiresInDays: z.number().int().min(1).max(3650).nullable(),
  reason,
});

export async function adjustUserPoints(input: z.input<typeof pointSchema>): Promise<ActionResult<{ balance: number }>> {
  const admin = await currentAdmin();
  if (!admin) return fail(NOT_ADMIN);
  const parsed = pointSchema.safeParse(input);
  if (!parsed.success) return fail(firstIssue(parsed.error));
  const { direction, kind, amount, expiresInDays, reason: why } = parsed.data;
  if (direction === "grant" && kind === "paid") {
    const error = paidGrantError(why, parsed.data.paidConfirmed);
    if (error) return fail(error);
  }
  if (!(await userExists(parsed.data.userId))) return fail("사용자를 찾을 수 없어요");

  const kindLabel = LOT_KIND_LABEL[kind];
  const days = direction === "grant" && kind !== "paid" && expiresInDays ? ` · ${expiresInDays}일` : "";
  let balance: number;
  try {
    // 기록을 남기지 못하면 지급·회수도 하지 않는다. 누가 했는지는 이 기록에만 남는다(거래 내역은 사용자에게 보인다).
    balance = await db.transaction(async (tx) => {
      const after =
        direction === "grant"
          ? await grantPoints(
              parsed.data.userId,
              amount,
              "admin",
              `운영자 지급(${kindLabel}): ${why}`,
              { kind, expiresInDays: kind === "paid" ? null : expiresInDays },
              tx,
            )
          : (await spendPoints(parsed.data.userId, amount, "admin", `운영자 회수(${kindLabel}): ${why}`, { onlyKind: kind }, tx)).balance;
      await logAdminAction(
        admin,
        "user",
        parsed.data.userId,
        direction === "grant" ? "point_grant" : "point_revoke",
        `${kindLabel} ${amount.toLocaleString()}${days} · ${why}`,
        tx,
      );
      return after;
    });
  } catch (err) {
    if (err instanceof InsufficientPointsError) {
      return fail(`회수할 ${kindLabel} ${POINT_NAME}이 부족해요 (보유 ${err.balance.toLocaleString()})`);
    }
    // DB 오류 메시지에는 쿼리 원문이 들어 있어 화면에 그대로 보여 주지 않는다.
    console.error("[admin:points]", err);
    return fail("처리하지 못했어요");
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

// ── 유료 크라운 유효기간 ────────────────────────────────────────────────

/**
 * 유료 크라운 한 묶음의 유효기간을 1년 늘린다(충전한 날부터 5년까지, 이용약관 '유료 서비스와 크라운').
 * 회원이 끝나기 전에 메일로 요청했는데 처리가 늦었거나 이의신청이 받아들여진 경우를 위해, 이미 끝난 만료분도 되살려 늘린다.
 */
export async function extendUserPaidCrowns(targetId: string, lotId: string, why: string): Promise<ActionResult<{ until: string }>> {
  const admin = await currentAdmin();
  if (!admin) return fail(NOT_ADMIN);
  const parsed = z.object({ targetId: userId, lotId: z.uuid(), why: reason }).safeParse({ targetId, lotId, why });
  if (!parsed.success) return fail(firstIssue(parsed.error));
  let done;
  try {
    // 기록을 남기지 못하면 연장도 하지 않는다.
    done = await db.transaction(async (tx) => {
      const [extended] = await extendPaidLots(parsed.data.targetId, { lotId: parsed.data.lotId, restoreExpired: true }, tx);
      if (extended) {
        await logAdminAction(
          admin,
          "user",
          parsed.data.targetId,
          extended.restored ? "paid_expiry_restore" : "paid_expiry_extend",
          `${extended.id.slice(0, 8)} ${extended.amount.toLocaleString()}개 ${expiryDayLabel(extended.from)} → ${expiryDayLabel(extended.to)} · ${parsed.data.why}`,
          tx,
        );
      }
      return extended;
    });
  } catch (err) {
    console.error("[admin:paid-extend]", err);
    return fail("처리하지 못했어요");
  }
  if (!done) return fail("늘릴 수 없는 묶음이에요. 충전한 날부터 5년에 닿았거나, 환불 신청 기간이 끝났거나, 결과를 기다리는 환불이 걸려 있어요");
  const until = expiryDayLabel(done.to);
  await notify(parsed.data.targetId, {
    type: "system",
    title: done.restored
      ? `유효기간이 지난 충전 ${POINT_NAME} ${done.amount.toLocaleString()}개를 다시 쓸 수 있어요`
      : `충전 ${POINT_NAME} ${done.amount.toLocaleString()}개의 유효기간을 연장했어요`,
    body: `${until}까지 쓸 수 있어요.`,
    href: "/store#paid-validity",
  });
  refresh();
  return ok({ until });
}

// ── 일괄 지급 ─────────────────────────────────────────────────────────────

const bulkSchema = z.object({
  /** 이메일 또는 사용자 ID. 줄바꿈·쉼표·공백으로 구분 */
  recipients: z.string().trim().min(1, "받을 사람을 입력하세요").max(100_000),
  kind: z.enum(["paid", "bonus", "dev"]),
  paidConfirmed: z.boolean().optional(),
  amount: z.number().int("정수로 입력하세요").min(1, "1 이상 입력하세요").max(1_000_000, "1명에게 한 번에 100만까지 줄 수 있어요"),
  expiresInDays: z.number().int().min(1).max(3650).nullable(),
  reason,
  /** 받은 사람을 이 기수의 파운딩 제작자로 지정한다(클로즈베타 1기 = 1). 박탈된 사람은 건너뛴다 */
  foundingCohort: z.number().int().min(1).max(99).nullable().default(null),
});

/**
 * 같은 금액·종류·유효기간을 여러 사용자에게 한 번에 지급한다(클로즈베타 개발용 드립·테스터 체험 드립).
 * 찾지 못한 이메일·ID는 건너뛰고 돌려준다. 지급은 사람마다 따로 처리해 한 명이 실패해도 나머지는 받는다.
 */
export async function grantPointsBulk(
  input: z.input<typeof bulkSchema>,
): Promise<ActionResult<{ granted: number; notFound: string[]; failed: string[] }>> {
  const admin = await currentAdmin();
  if (!admin) return fail(NOT_ADMIN);
  const parsed = bulkSchema.safeParse(input);
  if (!parsed.success) return fail(firstIssue(parsed.error));
  const { kind, amount, expiresInDays, reason: why, foundingCohort } = parsed.data;
  if (kind === "paid") {
    const error = paidGrantError(why, parsed.data.paidConfirmed);
    if (error) return fail(error);
  }
  const { items, emails, ids } = parseRecipients(parsed.data.recipients);
  if (items.length > BULK_GRANT_MAX) return fail(`한 번에 ${BULK_GRANT_MAX.toLocaleString()}명까지 지급할 수 있어요`);

  const found = await db
    .select({ id: user.id, email: user.email })
    .from(user)
    .where(or(emails.length ? inArray(sql`lower(${user.email})`, emails) : undefined, ids.length ? inArray(user.id, ids) : undefined));
  const byEmail = new Map(found.map((u) => [u.email.toLowerCase(), u.id]));
  const byId = new Set(found.map((u) => u.id));
  const notFound = [...emails.filter((e) => !byEmail.has(e)), ...ids.filter((i) => !byId.has(i))];
  const targets = [...new Set([...emails.map((e) => byEmail.get(e)), ...ids.filter((i) => byId.has(i))].filter((v): v is string => Boolean(v)))];
  if (!targets.length) return fail("받을 사람을 찾지 못했어요. 이메일·ID를 확인해 주세요");

  const label = LOT_KIND_LABEL[kind];
  const failed: string[] = [];
  for (const id of targets) {
    try {
      await grantPoints(id, amount, "admin", `운영자 지급(${label}): ${why}`, { kind, expiresInDays: kind === "paid" ? null : expiresInDays });
      await notify(id, { type: "reward", title: `${amount.toLocaleString()} ${POINT_NAME}이 지급되었어요`, body: why, href: "/points" });
    } catch (err) {
      console.error("[admin:bulk-grant]", id, err);
      failed.push(id);
    }
  }
  const granted = targets.length - failed.length;
  if (foundingCohort) {
    await db
      .update(user)
      .set({ foundingStatus: "active", foundingCohort, foundingSince: new Date(), foundingMissMonths: 0 })
      .where(and(inArray(user.id, targets), ne(user.foundingStatus, "revoked")));
  }
  await logAdminAction(
    admin,
    "user",
    "bulk",
    "bulk_grant",
    `${label} ${amount.toLocaleString()} × ${granted}명${expiresInDays && kind !== "paid" ? ` · ${expiresInDays}일` : ""}${foundingCohort ? ` · ${FOUNDING_NAME} ${foundingCohort}기 지정` : ""} · ${why}${notFound.length ? ` · 못 찾음 ${notFound.length}` : ""}${failed.length ? ` · 실패 ${failed.length}` : ""}`,
  );
  refresh();
  return ok({ granted, notFound, failed });
}

// ── 스타 ────────────────────────────────────────────────────────────────

const starSchema = z.object({
  userId,
  direction: z.enum(["grant", "revoke"]),
  amount: z.number().int("정수로 입력하세요").min(1, "1 이상 입력하세요").max(100_000_000),
  reason,
});

export async function adjustUserStars(input: z.input<typeof starSchema>): Promise<ActionResult> {
  const admin = await currentAdmin();
  if (!admin) return fail(NOT_ADMIN);
  const parsed = starSchema.safeParse(input);
  if (!parsed.success) return fail(firstIssue(parsed.error));
  const { direction, amount, reason: why } = parsed.data;
  if (!(await userExists(parsed.data.userId))) return fail("사용자를 찾을 수 없어요");
  try {
    await db.transaction(async (tx) => {
      if (direction === "grant") await grantStars(parsed.data.userId, amount, "admin", `운영자 지급: ${why}`, null, tx);
      else await spendStars(parsed.data.userId, amount, "admin", `운영자 회수: ${why}`, tx);
      await logAdminAction(
        admin,
        "user",
        parsed.data.userId,
        direction === "grant" ? "star_grant" : "star_revoke",
        `${amount.toLocaleString()} · ${why}`,
        tx,
      );
    });
  } catch (err) {
    if (err instanceof InsufficientStarsError) return fail(`회수할 ${STAR_NAME}이 부족해요`);
    console.error("[admin:stars]", err);
    return fail("처리하지 못했어요");
  }
  await notify(parsed.data.userId, {
    type: direction === "grant" ? "reward" : "system",
    title: `${amount.toLocaleString()} ${STAR_NAME}이 ${direction === "grant" ? "지급" : "회수"}되었어요`,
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
  const row = await db.transaction(async (tx) => {
    const [updated] = await tx
      .update(user)
      .set({ role: parsed.data.role })
      .where(eq(user.id, parsed.data.targetId))
      .returning({ id: user.id });
    // 관리자 좋아요는 좋아요 수에 세지 않으므로, 권한이 바뀌면 이 사람이 좋아요한 캐릭터의 좋아요 수를 같은 기준으로 다시 센다.
    if (updated) await recountLikesBy(updated.id, tx);
    return updated;
  });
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
      title: `${gradeInfo(parsed.data.grade).label} 제작자로 지정되었어요`,
      body: "제작자 클럽에서 등급 혜택을 확인해 보세요.",
      href: "/creator-club",
    });
  }
  refresh();
  return ok(undefined);
}

// ── 이용 정지 ───────────────────────────────────────────────────────────

export async function suspendUser(targetId: string, days: number, why: string): Promise<ActionResult<Suspended>> {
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
  const count = await db.transaction(async tx => {
    await tx.select({ id: user.id }).from(user).where(eq(user.id, targetId)).for("update");
    const removed = await tx.delete(session).where(eq(session.userId, targetId)).returning({ id: session.id });
    const mobile = await revokeMobileSessions(tx, targetId);
    return removed.length + mobile.length;
  });
  refresh();
  return ok({ count });
}

// ── 파운딩 제작자 ────────────────────────────────────────────────────

const foundingSchema = z.object({
  targetId: userId,
  status: z.enum(["", "active", "resting", "revoked"]),
  cohort: z.number().int().min(1).max(99).nullable(),
  reason: z.string().trim().max(100).default(""),
});

/** 파운딩 상태를 바꾼다(지정·휴식·영구 박탈·해제, lib/founding.ts). 박탈은 중대 위반 제재 때만 쓴다 */
export async function setFoundingStatus(input: z.input<typeof foundingSchema>): Promise<ActionResult> {
  const admin = await currentAdmin();
  if (!admin) return fail(NOT_ADMIN);
  const parsed = foundingSchema.safeParse(input);
  if (!parsed.success) return fail(firstIssue(parsed.error));
  const { targetId, status, cohort, reason: why } = parsed.data;
  if (status === "revoked" && !why) return fail("박탈 사유를 입력하세요");
  const [before] = await db.select({ status: user.foundingStatus }).from(user).where(eq(user.id, targetId));
  if (!before) return fail("사용자를 찾을 수 없어요");
  await db
    .update(user)
    .set({
      foundingStatus: status,
      foundingCohort: status ? cohort : null,
      foundingMissMonths: 0,
      ...(status === "active" && !before.status ? { foundingSince: new Date() } : {}),
      ...(!status ? { foundingSince: null } : {}),
    })
    .where(eq(user.id, targetId));
  await logAdminAction(admin, "user", targetId, "founding", `${before.status || "아님"} → ${status || "아님"}${cohort ? ` · ${cohort}기` : ""}${why ? ` · ${why}` : ""}`);
  if (status === "active" && before.status !== "active") {
    await notify(targetId, {
      type: "reward",
      title: cohort ? `${FOUNDING_NAME} ${cohort}기로 지정되었어요` : `${FOUNDING_NAME}로 지정되었어요`,
      body: `배분율 +${Math.round(FOUNDING_BONUS_RATE * 100)}%p, ${FOUNDING_NAME} 배지를 서비스 운영 기간 동안 드려요.`,
      href: "/creator-club",
    });
  }
  refresh();
  return ok(undefined);
}

// ── 아른 클럽 ───────────────────────────────────────────────────────────

/** 아른 클럽 등급을 운영자가 정한다(대공 초청, 오류 바로잡기, lib/club-tiers.ts). 역대 최고 등급도 함께 올린다 */
export async function setClubTier(targetId: string, tier: string, reason: string): Promise<ActionResult> {
  const admin = await currentAdmin();
  if (!admin) return fail(NOT_ADMIN);
  const parsed = z
    .object({ targetId: userId, tier: z.enum(CLUB_TIERS.map((t) => t.id) as [ClubTierId, ...ClubTierId[]]), reason: z.string().trim().max(100) })
    .safeParse({ targetId, tier, reason });
  if (!parsed.success) return fail("잘못된 등급입니다");
  const [before] = await db.select({ tier: user.clubTier, best: user.clubBestTier }).from(user).where(eq(user.id, parsed.data.targetId));
  if (!before) return fail("사용자를 찾을 수 없어요");
  const best = tierIndex(parsed.data.tier) > tierIndex(before.best) ? parsed.data.tier : before.best;
  // 처음 닿은 등급의 승급 축하를 먼저 준다(대공은 초청으로만 오르므로 이 경로가 유일하다). 한 번만 주므로 다시 지정해도 겹치지 않는다.
  await grantPromotionRewards(parsed.data.targetId, before.best, parsed.data.tier);
  await db.update(user).set({ clubTier: parsed.data.tier, clubBestTier: best, clubGrace: false }).where(eq(user.id, parsed.data.targetId));
  await logAdminAction(admin, "user", parsed.data.targetId, "club_tier", `${before.tier} → ${parsed.data.tier}${parsed.data.reason ? ` · ${parsed.data.reason}` : ""}`);
  if (tierIndex(parsed.data.tier) > tierIndex(before.tier)) {
    await notify(parsed.data.targetId, {
      type: "reward",
      title: parsed.data.tier === "archduke" ? "아른 클럽 대공으로 초청되었어요" : `아른 클럽 ${tierInfo(parsed.data.tier).label} 등급이 되었어요`,
      body: "마이페이지에서 등급 혜택을 확인해 보세요.",
      href: "/me/club",
    });
  }
  refresh();
  return ok(undefined);
}
