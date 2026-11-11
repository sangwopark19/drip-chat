"use server";

import { and, eq, ne, sql } from "drizzle-orm";
import { refresh } from "next/cache";
import { z } from "zod";
import { db } from "@/db";
import { adultVerifications, aiModels, imageModels, user } from "@/db/schema";
import { currentAdmin, logAdminAction, NOT_ADMIN } from "@/lib/actions/admin-guard";
import { MODEL_BADGES } from "@/lib/actions/admin-options";
import { fail, ok, type ActionResult } from "@/lib/actions/result";
import { syncVeniceModels, type VeniceSyncResult } from "@/lib/ai/venice-catalog";
import { syncVenicePrices, type VenicePriceSyncResult } from "@/lib/ai/venice-pricing";
import { notify } from "@/lib/notifications";

// ── 모델 카탈로그 ───────────────────────────────────────────────────────

const modelSchema = z
  .object({
    id: z.string().min(1).max(200),
    name: z.string().trim().min(1, "모델 이름을 입력하세요").max(80, "모델 이름은 80자 이하로 입력하세요"),
    description: z.string().trim().max(200, "설명은 200자 이하로 입력하세요"),
    tier: z.enum(["free", "standard", "premium"]),
    cost: z.number().int("차감 크라운은 정수여야 합니다").min(0, "차감 크라운은 0 이상이어야 합니다").max(100_000),
    enabled: z.boolean(),
    isDefault: z.boolean(),
    sortOrder: z.number().int("정렬 순서는 정수여야 합니다").min(-100_000).max(100_000),
    badge: z.enum(MODEL_BADGES),
    /** 할인 전 차감액. sale 배지일 때 취소선으로 보여 준다 */
    listCost: z.number().int("할인 전 차감은 정수여야 합니다").min(0).max(100_000).nullable(),
    /** 아른 클럽 선공개 최소 등급과 끝나는 날(YYYY-MM-DD, 그날 KST 24시까지) */
    earlyTier: z.enum(["", "earl", "marquis"]).default(""),
    earlyUntil: z
      .string()
      .regex(/^\d{4}-\d{2}-\d{2}$/)
      .nullable()
      .default(null),
  })
  .refine((v) => v.listCost === null || v.listCost > v.cost, "할인 전 차감은 현재 차감보다 커야 해요");

export async function updateModel(input: z.input<typeof modelSchema>): Promise<ActionResult> {
  if (!(await currentAdmin())) return fail(NOT_ADMIN);
  const parsed = modelSchema.safeParse(input);
  if (!parsed.success) return fail(parsed.error.issues[0]?.message ?? "잘못된 입력입니다");
  const { id, earlyUntil, ...rest } = parsed.data;
  const values = {
    ...rest,
    earlyUntil: rest.earlyTier && earlyUntil ? new Date(new Date(`${earlyUntil}T00:00:00+09:00`).getTime() + 86_400_000) : null,
  };

  const [existing] = await db.select({ isDefault: aiModels.isDefault }).from(aiModels).where(eq(aiModels.id, id));
  if (!existing) return fail("모델을 찾을 수 없어요");
  if (values.isDefault && !values.enabled) return fail("기본 모델은 활성화되어 있어야 해요");
  if (values.isDefault && values.earlyTier) return fail("기본 모델은 아른 클럽 선공개로 둘 수 없어요");
  if (existing.isDefault && !values.isDefault) return fail("기본 모델은 하나 있어야 해요. 다른 모델을 기본으로 지정하세요");

  await db.transaction(async (tx) => {
    // 기본 모델은 하나만: 이 모델을 기본으로 지정하면 나머지는 해제한다.
    if (values.isDefault) {
      await tx
        .update(aiModels)
        .set({ isDefault: false })
        .where(and(eq(aiModels.isDefault, true), ne(aiModels.id, id)));
    }
    await tx.update(aiModels).set(values).where(eq(aiModels.id, id));
  });
  refresh();
  return ok(undefined);
}

export async function syncModels(addMissing: boolean): Promise<ActionResult<VeniceSyncResult>> {
  if (!(await currentAdmin())) return fail(NOT_ADMIN);
  try {
    const result = await syncVeniceModels({ addMissing: addMissing === true });
    refresh();
    return ok(result);
  } catch (err) {
    return fail(err instanceof Error ? err.message : "Venice 모델 동기화에 실패했어요");
  }
}

/** AI 원가 계산용 Venice 단가를 받아 두고, 단가가 없어 비어 있던 원가 기록을 채운다. */
export async function syncPrices(): Promise<ActionResult<VenicePriceSyncResult>> {
  if (!(await currentAdmin())) return fail(NOT_ADMIN);
  try {
    const result = await syncVenicePrices();
    refresh();
    return ok(result);
  } catch (err) {
    return fail(err instanceof Error ? err.message : "Venice 단가 동기화에 실패했어요");
  }
}

// ── 이미지 모델 ─────────────────────────────────────────────────────────

const imageModelSchema = z.object({
  id: z.string().min(1).max(200),
  name: z.string().trim().min(1, "모델 이름을 입력하세요").max(80, "모델 이름은 80자 이하로 입력하세요"),
  description: z.string().trim().max(200, "설명은 200자 이하로 입력하세요"),
  cost: z.number().int("장당 차감은 정수여야 합니다").min(0, "장당 차감은 0 이상이어야 합니다").max(100_000),
  enabled: z.boolean(),
  isDefault: z.boolean(),
  allowsAdult: z.boolean(),
  aspectRatios: z
    .array(z.string().regex(/^\d{1,2}:\d{1,2}$/, "비율 형식이 올바르지 않아요"))
    .min(1, "지원 비율을 하나 이상 고르세요")
    .max(10),
  sortOrder: z.number().int("정렬 순서는 정수여야 합니다").min(-100_000).max(100_000),
});

export async function updateImageModel(input: z.input<typeof imageModelSchema>): Promise<ActionResult> {
  if (!(await currentAdmin())) return fail(NOT_ADMIN);
  const parsed = imageModelSchema.safeParse(input);
  if (!parsed.success) return fail(parsed.error.issues[0]?.message ?? "잘못된 입력입니다");
  const { id, ...values } = parsed.data;

  const [existing] = await db.select({ isDefault: imageModels.isDefault }).from(imageModels).where(eq(imageModels.id, id));
  if (!existing) return fail("이미지 모델을 찾을 수 없어요");
  if (values.isDefault && !values.enabled) return fail("기본 모델은 노출되어 있어야 해요");
  if (existing.isDefault && !values.isDefault) return fail("기본 모델은 하나 있어야 해요. 다른 모델을 기본으로 지정하세요");

  await db.transaction(async (tx) => {
    if (values.isDefault) {
      await tx
        .update(imageModels)
        .set({ isDefault: false })
        .where(and(eq(imageModels.isDefault, true), ne(imageModels.id, id)));
    }
    await tx
      .update(imageModels)
      .set({ ...values, aspectRatios: [...new Set(values.aspectRatios)] })
      .where(eq(imageModels.id, id));
  });
  refresh();
  return ok(undefined);
}

// ── 성인 인증 직접 지정 (본인인증 연동 전 임시 수단) ────────────────────

const adultSchema = z.union([
  z.object({ email: z.string().trim().toLowerCase().email("올바른 이메일을 입력하세요"), verified: z.boolean() }),
  z.object({ userId: z.string().trim().min(1).max(100), verified: z.boolean() }),
]);

/** 이메일 또는 사용자 ID로 성인 인증을 승인·해제한다. 승인하면 대기 중인 신청도 함께 승인한다. */
export async function setAdultVerified(
  input: z.input<typeof adultSchema>,
): Promise<ActionResult<{ name: string; email: string; adultVerified: boolean }>> {
  const admin = await currentAdmin();
  if (!admin) return fail(NOT_ADMIN);
  const parsed = adultSchema.safeParse(input);
  if (!parsed.success) return fail(parsed.error.issues[0]?.message ?? "잘못된 입력입니다");
  const { verified } = parsed.data;
  const target = "email" in parsed.data ? eq(sql`lower(${user.email})`, parsed.data.email) : eq(user.id, parsed.data.userId);

  // 기록을 남기지 못하면 인증도 바꾸지 않는다. 신청 없이 켜면 누가 켰는지가 이 기록에만 남는다.
  let row: { id: string; name: string; email: string; adultVerified: boolean } | null;
  try {
    row = await db.transaction(async (tx) => {
      const [updated] = await tx
        .update(user)
        // 인증을 해제하면 성인 콘텐츠 표시 설정도 함께 끈다.
        .set(verified ? { adultVerified: true } : { adultVerified: false, showAdult: false })
        .where(target)
        .returning({ id: user.id, name: user.name, email: user.email, adultVerified: user.adultVerified });
      if (!updated) return null;
      if (verified) {
        await tx
          .update(adultVerifications)
          .set({ status: "approved", note: "운영자 직접 승인", reviewedBy: admin.id, reviewedAt: new Date() })
          .where(and(eq(adultVerifications.userId, updated.id), eq(adultVerifications.status, "pending")));
      }
      await logAdminAction(admin, "user", updated.id, verified ? "adult_verified" : "adult_unverified", "", tx);
      return updated;
    });
  } catch (err) {
    console.error("[admin:adult]", err);
    return fail("처리하지 못했어요");
  }
  if (!row) return fail("해당 사용자를 찾을 수 없어요");

  await notify(row.id, {
    type: "system",
    title: verified ? "성인 인증이 완료되었어요" : "성인 인증이 해제되었어요",
    body: verified ? "콘텐츠 설정에서 성인 콘텐츠 보기를 켤 수 있어요." : "문의가 있으면 고객센터로 연락해 주세요.",
    href: "/me",
  });
  refresh();
  return ok({ name: row.name, email: row.email, adultVerified: row.adultVerified });
}
