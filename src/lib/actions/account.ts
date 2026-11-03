"use server";

import { and, eq, isNotNull, sql } from "drizzle-orm";
import { refresh } from "next/cache";
import { headers } from "next/headers";
import { APIError } from "better-auth/api";
import { z } from "zod";
import { db } from "@/db";
import { account, adultVerifications, user } from "@/db/schema";
import { authErrorMessage } from "@/components/auth/auth-error";
import { ADULT_AGE, PASSWORD_MAX } from "@/components/me/limits";
import { WITHDRAWAL_CONFIRM_TEXT, WITHDRAWAL_DETAIL_MAX, WITHDRAWAL_REASONS } from "@/components/settings/withdrawal-reasons";
import { auth } from "@/lib/auth";
import { APP_NAME } from "@/lib/config";
import { NOTIFICATION_TYPES, notify, type NotificationType } from "@/lib/notifications";
import { kstDay } from "@/lib/points";
import { rateLimit } from "@/lib/rate-limit";
import { getCurrentUser, getPendingWithdrawal } from "@/lib/session";
import { requestWithdrawal, restoreWithdrawal } from "@/lib/withdrawal";
import { fail, ok, type ActionResult } from "./result";

// ── 성인 인증 신청 ──────────────────────────────────────────────────────

const adultSchema = z.object({ birthYear: z.number().int() });

/**
 * 출생연도로 성인 인증을 신청한다. 본인인증 연동 전까지 운영자가 확인 후 승인한다.
 * 청소년보호법 기준(만 19세가 되는 해의 1월 1일부터 청소년 아님)으로 연도만 비교한다.
 */
export async function requestAdultVerification(input: z.input<typeof adultSchema>): Promise<ActionResult> {
  const current = await getCurrentUser();
  if (!current) return fail("로그인이 필요합니다");
  if (current.adultVerified) return fail("이미 성인 인증이 완료된 계정이에요");
  const parsed = adultSchema.safeParse(input);
  if (!parsed.success) return fail("출생연도를 숫자 4자리로 입력해 주세요");
  const { birthYear } = parsed.data;
  const thisYear = Number(kstDay().slice(0, 4));
  if (birthYear < 1900 || birthYear > thisYear) return fail("출생연도를 올바르게 입력해 주세요");
  if (thisYear - birthYear < ADULT_AGE) return fail(`만 ${ADULT_AGE}세 이상만 성인 인증을 신청할 수 있어요`);

  const [row] = await db.select({ birthDate: user.birthDate }).from(user).where(eq(user.id, current.id));
  if (row?.birthDate && Number(row.birthDate.slice(0, 4)) !== birthYear) {
    return fail("기본 프로필의 생년월일과 출생연도가 달라요. 프로필을 먼저 확인해 주세요");
  }
  if (!(await rateLimit(`adult-verify:${current.id}`, 3, 3600))) return fail("신청이 너무 잦아요. 잠시 후 다시 시도해 주세요");

  const [pending] = await db
    .select({ id: adultVerifications.id })
    .from(adultVerifications)
    .where(and(eq(adultVerifications.userId, current.id), eq(adultVerifications.status, "pending")))
    .limit(1);
  if (pending) return fail("이미 신청한 내용을 확인하고 있어요. 결과가 나오면 알림으로 알려 드릴게요");

  await db.insert(adultVerifications).values({ userId: current.id, birthYear });
  refresh();
  return ok(undefined);
}

// ── 알림 설정 ───────────────────────────────────────────────────────────

const optionalTypes = (Object.keys(NOTIFICATION_TYPES) as NotificationType[]).filter((t) => NOTIFICATION_TYPES[t].optional);

const prefSchema = z.object({
  type: z.enum(optionalTypes as [NotificationType, ...NotificationType[]]),
  enabled: z.boolean(),
});

export async function updateNotificationPref(input: z.input<typeof prefSchema>): Promise<ActionResult> {
  const current = await getCurrentUser();
  if (!current) return fail("로그인이 필요합니다");
  const parsed = prefSchema.safeParse(input);
  if (!parsed.success) return fail("잘못된 설정입니다");
  const patch = JSON.stringify({ [parsed.data.type]: parsed.data.enabled });
  await db
    .update(user)
    .set({ notificationPrefs: sql`${user.notificationPrefs} || ${patch}::jsonb` })
    .where(eq(user.id, current.id));
  refresh();
  return ok(undefined);
}

// ── 마케팅 수신 동의 ────────────────────────────────────────────────────

const consentSchema = z.object({ marketing: z.boolean(), night: z.boolean() });

/** 마케팅·야간 수신 동의를 바꾸고 처리 결과를 알림으로 남긴다(동의 일시 기록). */
export async function updateMarketingConsent(
  input: z.input<typeof consentSchema>,
): Promise<ActionResult<{ marketing: boolean; night: boolean; changedAt: string }>> {
  const current = await getCurrentUser();
  if (!current) return fail("로그인이 필요합니다");
  const parsed = consentSchema.safeParse(input);
  if (!parsed.success) return fail("잘못된 설정입니다");
  const marketing = parsed.data.marketing;
  // 야간 수신은 마케팅 수신에 딸린 항목이다.
  const night = marketing && parsed.data.night;

  const [before] = await db
    .select({ marketing: user.marketingConsent, night: user.nightConsent })
    .from(user)
    .where(eq(user.id, current.id));
  if (!before) return fail("사용자를 찾을 수 없어요");
  const now = new Date();
  if (before.marketing === marketing && before.night === night) {
    return ok({ marketing, night, changedAt: now.toISOString() });
  }

  await db
    .update(user)
    .set({ marketingConsent: marketing, nightConsent: night, marketingConsentAt: now })
    .where(eq(user.id, current.id));

  const day = kstDay(now);
  const what =
    before.marketing !== marketing
      ? `이벤트·혜택 정보 수신 ${marketing ? "동의" : "거부"}`
      : `야간(오후 9시~오전 8시) 혜택 알림 수신 ${night ? "동의" : "거부"}`;
  await notify(current.id, {
    type: "system",
    title: "광고성 정보 수신 설정 변경 안내",
    body: `${APP_NAME}에서 ${day}에 ${what} 처리를 완료했어요.`,
    href: "/settings/notifications",
  });
  refresh();
  return ok({ marketing, night, changedAt: now.toISOString() });
}

// ── 회원 탈퇴 ───────────────────────────────────────────────────────────

const reasonValues = WITHDRAWAL_REASONS.map((r) => r.value) as [string, ...string[]];

const deleteSchema = z.object({
  reason: z.enum(reasonValues),
  detail: z.string().trim().max(WITHDRAWAL_DETAIL_MAX).default(""),
  password: z.string().max(PASSWORD_MAX).optional(),
  confirmText: z.string().max(50).optional(),
});

/** 비밀번호가 설정된(이메일 가입 또는 재설정으로 비밀번호를 만든) 계정인지 */
async function hasPassword(userId: string) {
  const [row] = await db
    .select({ id: account.id })
    .from(account)
    .where(and(eq(account.userId, userId), eq(account.providerId, "credential"), isNotNull(account.password)))
    .limit(1);
  return Boolean(row);
}

/** 비밀번호 없이 탈퇴할 때 세션이 이만큼 안에 로그인한 것이어야 한다 (Better Auth freshAge 기본값과 같다) */
const FRESH_SESSION_MS = 24 * 60 * 60 * 1000;

/**
 * 탈퇴를 신청한다. 바로 지우지 않고 WITHDRAWAL_GRACE_DAYS 동안 탈퇴 대기로 두며(lib/withdrawal.ts), 모든 기기에서 로그아웃된다.
 * - 비밀번호가 있는 계정: 비밀번호를 확인한다.
 * - 소셜 가입 계정: 확인 문구를 입력받고, 로그인한 지 24시간이 지나지 않은 세션인지 확인한다.
 */
export async function deleteAccount(input: z.input<typeof deleteSchema>): Promise<ActionResult> {
  const current = await getCurrentUser();
  if (!current) return fail("로그인이 필요합니다");
  const parsed = deleteSchema.safeParse(input);
  if (!parsed.success) return fail("탈퇴 사유를 선택해 주세요");
  const { reason, detail, password, confirmText } = parsed.data;
  if (!(await rateLimit(`delete-account:${current.id}`, 5, 600))) return fail("요청이 너무 잦아요. 잠시 후 다시 시도해 주세요");

  const withPassword = await hasPassword(current.id);
  if (withPassword && !password) return fail("비밀번호를 입력해 주세요");
  if (!withPassword && confirmText?.trim() !== WITHDRAWAL_CONFIRM_TEXT) {
    return fail(`확인 문구 '${WITHDRAWAL_CONFIRM_TEXT}'를 정확히 입력해 주세요`);
  }

  try {
    if (withPassword) {
      await auth.api.verifyPassword({ body: { password: password ?? "" }, headers: await headers() });
    } else {
      const session = await auth.api.getSession({ headers: await headers(), query: { disableRefresh: true } });
      if (!session || Date.now() - new Date(session.session.createdAt).getTime() >= FRESH_SESSION_MS) {
        return fail(authErrorMessage({ code: "SESSION_EXPIRED" }));
      }
    }
  } catch (err) {
    if (err instanceof APIError) {
      const body = (err.body ?? {}) as { code?: string; message?: string };
      return fail(authErrorMessage({ code: body.code, message: body.message, status: err.statusCode }));
    }
    console.error("[deleteAccount]", err);
    return fail("탈퇴를 처리하지 못했어요. 잠시 후 다시 시도해 주세요");
  }

  const label = WITHDRAWAL_REASONS.find((r) => r.value === reason)?.label ?? reason;
  try {
    await requestWithdrawal(current.id, detail ? `${label}: ${detail}` : label);
  } catch (err) {
    console.error("[deleteAccount]", err);
    return fail("탈퇴를 처리하지 못했어요. 잠시 후 다시 시도해 주세요");
  }
  return ok(undefined);
}

/** 탈퇴 대기 화면에서 탈퇴를 철회한다 */
export async function cancelWithdrawal(): Promise<ActionResult> {
  const pending = await getPendingWithdrawal();
  if (!pending) return fail("탈퇴 대기 중인 계정이 아니에요");
  if (!(await restoreWithdrawal(pending.id))) return fail("탈퇴를 철회하지 못했어요. 잠시 후 다시 시도해 주세요");
  return ok(undefined);
}
