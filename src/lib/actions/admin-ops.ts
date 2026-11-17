"use server";

import { and, eq } from "drizzle-orm";
import { refresh } from "next/cache";
import { z } from "zod";
import { db } from "@/db";
import { adultVerifications, payoutRequests, user } from "@/db/schema";
import {
  ADULT_CONTENT_LEVEL_INFO,
  ADULT_CONTENT_LEVELS,
  ADULT_CONTENT_VISIBILITY_INFO,
  type AdultContentLevel,
} from "@/lib/adult-content";
import { STAR_NAME } from "@/lib/config";
import { grantStars, settleCreatorEarnings } from "@/lib/creator";
import { withJosa } from "@/lib/josa";
import { notify } from "@/lib/notifications";
import { expirePointLots, kstDay } from "@/lib/points";
import {
  formatAttendanceBonuses,
  formatRouletteSlots,
  formatStepUpRates,
  parseAttendanceBonuses,
  parseRouletteSlots,
  parseStepUpRates,
} from "@/lib/rewards-config";
import { getAdultContentLevel, getSetting, setSetting } from "@/lib/settings";
import { currentAdmin, firstIssue, logAdminAction, NOT_ADMIN } from "./admin-guard";
import { fail, ok, type ActionResult } from "./result";

const uuid = z.string().uuid();
const note = z.string().trim().max(300, "메모는 300자 이하로 입력하세요");

// ── 성인 인증 신청 ──────────────────────────────────────────────────────

export async function reviewAdultVerification(id: string, decision: "approved" | "rejected", reason: string): Promise<ActionResult> {
  const admin = await currentAdmin();
  if (!admin) return fail(NOT_ADMIN);
  const parsed = z
    .object({
      id: uuid,
      decision: z.enum(["approved", "rejected"]),
      reason: decision === "rejected" ? note.min(1, "반려 사유를 입력하세요") : note,
    })
    .safeParse({ id, decision, reason });
  if (!parsed.success) return fail(firstIssue(parsed.error));
  const approved = parsed.data.decision === "approved";

  const row = await db.transaction(async (tx) => {
    const [req] = await tx
      .update(adultVerifications)
      .set({ status: parsed.data.decision, note: parsed.data.reason, reviewedBy: admin.id, reviewedAt: new Date() })
      .where(and(eq(adultVerifications.id, parsed.data.id), eq(adultVerifications.status, "pending")))
      .returning({ userId: adultVerifications.userId });
    if (req && approved) await tx.update(user).set({ adultVerified: true }).where(eq(user.id, req.userId));
    return req;
  });
  if (!row) return fail("이미 처리된 신청이에요");

  await notify(
    row.userId,
    approved
      ? { type: "system", title: "성인 인증이 완료되었어요", body: "콘텐츠 설정에서 성인 콘텐츠 보기를 켤 수 있어요.", href: "/me" }
      : { type: "system", title: "성인 인증 신청이 반려되었어요", body: parsed.data.reason, href: "/me" },
  );
  refresh();
  return ok(undefined);
}

// ── 스타 정산 신청 ──────────────────────────────────────────────────────

/** 지급 완료 또는 반려(신청한 스타를 돌려준다). 결과를 신청자에게 알린다. */
export async function processPayout(id: string, decision: "paid" | "rejected", adminNote: string): Promise<ActionResult> {
  if (!(await currentAdmin())) return fail(NOT_ADMIN);
  const parsed = z
    .object({
      id: uuid,
      decision: z.enum(["paid", "rejected"]),
      adminNote: decision === "rejected" ? note.min(1, "반려 사유를 입력하세요") : note,
    })
    .safeParse({ id, decision, adminNote });
  if (!parsed.success) return fail(firstIssue(parsed.error));

  const [row] = await db
    .update(payoutRequests)
    .set({ status: parsed.data.decision, adminNote: parsed.data.adminNote, processedAt: new Date() })
    .where(and(eq(payoutRequests.id, parsed.data.id), eq(payoutRequests.status, "requested")))
    .returning({ userId: payoutRequests.userId, stars: payoutRequests.stars, net: payoutRequests.net });
  if (!row) return fail("이미 처리된 신청이에요");

  // 탈퇴로 계정이 지워진 신청은 돌려줄 곳·알릴 곳이 없어 상태만 바꾼다.
  if (!row.userId) {
    refresh();
    return ok(undefined);
  }
  const amount = `${row.stars.toLocaleString()} ${STAR_NAME}`;
  if (parsed.data.decision === "rejected") {
    await grantStars(row.userId, row.stars, "refund", `정산 신청 반려 환급: ${parsed.data.adminNote}`);
    await notify(row.userId, {
      type: "system",
      title: `${amount} 정산 신청이 반려되었어요`,
      body: `신청한 ${STAR_NAME}은 돌려 드렸어요. 사유: ${parsed.data.adminNote}`,
      href: "/creator-club",
    });
  } else {
    await notify(row.userId, {
      type: "system",
      title: `${amount} 정산금 지급을 마쳤어요`,
      // 신청 때 계산한 실지급액(원천징수 뺀 금액). 2026-11 전 신청은 net이 0이고 그때는 1플로린 = 1원이었다.
      body: `${(row.net > 0 ? row.net : row.stars).toLocaleString()}원을 등록한 계좌로 보냈어요.${parsed.data.adminNote ? ` ${parsed.data.adminNote}` : ""}`,
      href: "/creator-club",
    });
  }
  refresh();
  return ok(undefined);
}

// ── 운영 설정 ───────────────────────────────────────────────────────────

/** 리워드 칸·보너스 글자 (형식은 rewards-config.ts) */
const rewardText = (max: number, parse: (text: string) => { ok: true } | { ok: false; error: string }) =>
  z
    .string()
    .trim()
    .max(max)
    .superRefine((v, ctx) => {
      const parsed = parse(v);
      if (!parsed.ok) ctx.addIssue({ code: "custom", message: parsed.error });
    });

const settingsSchema = z.object({
  ttsModel: z.string().trim().min(1, "TTS 모델을 입력하세요").max(100),
  ttsVoiceFemale: z.string().trim().min(1, "여성 기본 보이스를 입력하세요").max(60),
  ttsVoiceMale: z.string().trim().min(1, "남성 기본 보이스를 입력하세요").max(60),
  chatImageModel: z.string().trim().max(100),
  chatImageEditModel: z.string().trim().max(100),
  chatImageEditFallback: z.string().trim().max(100),
  chatImageEditCost: z.number().int("정수로 입력하세요").min(0, "0 이상 입력하세요").max(100_000),
  chatAdultImageModel: z.string().trim().max(100),
  signupBonusEnabled: z.boolean(),
  rouletteEnabled: z.boolean(),
  rouletteSlots: rewardText(500, parseRouletteSlots),
  checkinAttendanceEnabled: z.boolean(),
  checkinAttendanceBonuses: rewardText(200, parseAttendanceBonuses),
  chargeStepUpEnabled: z.boolean(),
  chargeStepUpRates: rewardText(200, parseStepUpRates),
  foundingEnrollUntil: z.union([z.literal(""), z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "모집 마감일은 날짜로 입력하세요")]),
  foundingCap: z.number().int("정수로 입력하세요").min(0, "0 이상 입력하세요").max(100_000),
  firstPublishGrantFrom: z.union([z.literal(""), z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "지원금 시작일은 날짜로 입력하세요")]),
  firstPublishGrantUntil: z.union([z.literal(""), z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "지원금 끝 날짜는 날짜로 입력하세요")]),
  paybackWeekStart: z.union([z.literal(""), z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "페이백 위크 시작일은 날짜로 입력하세요")]),
  paybackWeekEnd: z.union([z.literal(""), z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "페이백 위크 끝 날짜는 날짜로 입력하세요")]),
  welcomeBackEnabled: z.boolean(),
  anniversaryEnabled: z.boolean(),
  imageDailyLimit: z.number().int("정수로 입력하세요").min(0, "0 이상 입력하세요").max(10_000),
  usdKrw: z.number().positive("환율은 0보다 커야 해요").max(100_000),
  dripRevenueRatio: z.number().min(0, "실수령 비율은 0~1 사이로 입력하세요").max(1, "실수령 비율은 0~1 사이로 입력하세요"),
});

export async function saveAppSettings(input: z.input<typeof settingsSchema>): Promise<ActionResult> {
  if (!(await currentAdmin())) return fail(NOT_ADMIN);
  const parsed = settingsSchema.safeParse(input);
  if (!parsed.success) return fail(firstIssue(parsed.error));
  const s = parsed.data;
  await setSetting("ttsModel", s.ttsModel);
  await setSetting("ttsVoiceFemale", s.ttsVoiceFemale);
  await setSetting("ttsVoiceMale", s.ttsVoiceMale);
  await setSetting("chatImageModel", s.chatImageModel);
  await setSetting("chatImageEditModel", s.chatImageEditModel);
  await setSetting("chatImageEditFallback", s.chatImageEditFallback);
  await setSetting("chatImageEditCost", s.chatImageEditCost);
  await setSetting("chatAdultImageModel", s.chatAdultImageModel);
  await setSetting("signupBonusEnabled", s.signupBonusEnabled);
  // 리워드 칸·보너스는 읽기 쉬운 같은 형식으로 다시 써서 저장한다.
  const slots = parseRouletteSlots(s.rouletteSlots);
  const attendance = parseAttendanceBonuses(s.checkinAttendanceBonuses);
  const stepUp = parseStepUpRates(s.chargeStepUpRates);
  await setSetting("rouletteEnabled", s.rouletteEnabled);
  if (slots.ok) await setSetting("rouletteSlots", formatRouletteSlots(slots.value));
  await setSetting("checkinAttendanceEnabled", s.checkinAttendanceEnabled);
  if (attendance.ok) await setSetting("checkinAttendanceBonuses", formatAttendanceBonuses(attendance.value));
  await setSetting("chargeStepUpEnabled", s.chargeStepUpEnabled);
  if (stepUp.ok) await setSetting("chargeStepUpRates", formatStepUpRates(stepUp.value));
  await setSetting("foundingEnrollUntil", s.foundingEnrollUntil);
  await setSetting("foundingCap", s.foundingCap);
  await setSetting("firstPublishGrantFrom", s.firstPublishGrantFrom);
  await setSetting("firstPublishGrantUntil", s.firstPublishGrantUntil);
  await setSetting("paybackWeekStart", s.paybackWeekStart);
  await setSetting("paybackWeekEnd", s.paybackWeekEnd);
  await setSetting("welcomeBackEnabled", s.welcomeBackEnabled);
  await setSetting("anniversaryEnabled", s.anniversaryEnabled);
  await setSetting("imageDailyLimit", s.imageDailyLimit);
  await setSetting("usdKrw", s.usdKrw);
  await setSetting("dripRevenueRatio", s.dripRevenueRatio);
  refresh();
  return ok(undefined);
}

// ── 성인 콘텐츠 수위 ────────────────────────────────────────────────────

/**
 * 성인 콘텐츠 수위를 바꾼다(다음 답변·이미지부터 적용). 결제대행사 심사 등에서 언제 누가 바꿨는지 보일 수 있게
 * 바꾼 기록을 admin_actions(setting / adultContentLevel)에 사유와 함께 남긴다.
 */
export async function saveAdultContentLevel(level: AdultContentLevel, reason: string): Promise<ActionResult> {
  const admin = await currentAdmin();
  if (!admin) return fail(NOT_ADMIN);
  const parsed = z.object({ level: z.enum(ADULT_CONTENT_LEVELS), reason: note }).safeParse({ level, reason });
  if (!parsed.success) return fail(firstIssue(parsed.error));
  const before = await getAdultContentLevel();
  const after = parsed.data.level;
  if (before === after) {
    refresh();
    return fail(`이미 ${withJosa(ADULT_CONTENT_LEVEL_INFO[after].label, "로")} 운영 중이에요`);
  }
  // 기록을 남기지 못하면 수위도 바꾸지 않는다. 따로 쓰면 다시 시도할 때 '이미 운영 중'이 돼 기록이 영영 빠진다.
  await db.transaction(async (tx) => {
    await setSetting("adultContentLevel", after, tx);
    await logAdminAction(
      admin,
      "setting",
      "adultContentLevel",
      `${ADULT_CONTENT_LEVEL_INFO[before].label} → ${ADULT_CONTENT_LEVEL_INFO[after].label}`,
      parsed.data.reason,
      tx,
    );
  });
  refresh();
  return ok(undefined);
}

// ── 성인 콘텐츠 노출 ────────────────────────────────────────────────────

/**
 * 성인 콘텐츠 노출을 켜고 끈다(다음 요청부터 모든 화면에 적용). 카드사·결제대행사 심사에서 언제 누가 숨겼는지 보일 수 있게
 * 바꾼 기록을 admin_actions(setting / adultContentVisible)에 사유와 함께 남긴다.
 */
export async function saveAdultContentVisible(visible: boolean, reason: string): Promise<ActionResult> {
  const admin = await currentAdmin();
  if (!admin) return fail(NOT_ADMIN);
  const parsed = z.object({ visible: z.boolean(), reason: note }).safeParse({ visible, reason });
  if (!parsed.success) return fail(firstIssue(parsed.error));
  const label = (v: boolean) => ADULT_CONTENT_VISIBILITY_INFO[v ? "on" : "off"].label;
  const before = await getSetting("adultContentVisible");
  const after = parsed.data.visible;
  if (before === after) {
    refresh();
    return fail(`이미 ${label(after)} 상태예요`);
  }
  // 기록을 남기지 못하면 설정도 바꾸지 않는다(성인 콘텐츠 수위와 같은 이유).
  await db.transaction(async (tx) => {
    await setSetting("adultContentVisible", after, tx);
    await logAdminAction(admin, "setting", "adultContentVisible", `${label(before)} → ${label(after)}`, parsed.data.reason, tx);
  });
  refresh();
  return ok(undefined);
}

// ── 수동 작업 (cron과 같은 작업을 즉시 실행) ────────────────────────────

/** 하루치 크리에이터 수익 정산. 같은 날을 다시 실행해도 이미 정산한 캐릭터는 건너뛴다. */
export async function runCreatorSettlement(day: string): Promise<ActionResult<{ characters: number; settled: number }>> {
  if (!(await currentAdmin())) return fail(NOT_ADMIN);
  const parsed = z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, "날짜를 YYYY-MM-DD 형식으로 입력하세요")
    .refine((d) => !Number.isNaN(new Date(`${d}T00:00:00Z`).getTime()), "올바른 날짜가 아니에요")
    .refine((d) => d < kstDay(), "오늘 이전 날짜만 정산할 수 있어요")
    .safeParse(day);
  if (!parsed.success) return fail(firstIssue(parsed.error));
  try {
    const result = await settleCreatorEarnings(parsed.data);
    refresh();
    return ok(result);
  } catch (err) {
    return fail(err instanceof Error ? err.message : "정산하지 못했어요");
  }
}

export async function runExpirePointLots(): Promise<ActionResult<{ users: number }>> {
  if (!(await currentAdmin())) return fail(NOT_ADMIN);
  try {
    const users = await expirePointLots();
    refresh();
    return ok({ users });
  } catch (err) {
    return fail(err instanceof Error ? err.message : "만료 처리를 하지 못했어요");
  }
}
