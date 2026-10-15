"use server";

import { and, eq, ne, sql } from "drizzle-orm";
import { refresh } from "next/cache";
import { z } from "zod";
import { db } from "@/db";
import { aiModels, user } from "@/db/schema";
import { fail, ok, type ActionResult } from "@/lib/actions/result";
import { syncVeniceModels, type VeniceSyncResult } from "@/lib/ai/venice-catalog";
import { getCurrentUser } from "@/lib/session";

/** 액션마다 관리자 권한을 다시 확인한다 (페이지 가드만 믿지 않는다). */
async function currentAdmin() {
  const current = await getCurrentUser();
  return current?.role === "admin" ? current : null;
}

// ── 모델 카탈로그 ───────────────────────────────────────────────────────

const modelSchema = z.object({
  id: z.string().min(1).max(200),
  name: z.string().trim().min(1, "모델 이름을 입력하세요").max(80, "모델 이름은 80자 이하로 입력하세요"),
  description: z.string().trim().max(200, "설명은 200자 이하로 입력하세요"),
  tier: z.enum(["free", "standard", "premium"]),
  cost: z.number().int("차감 드립은 정수여야 합니다").min(0, "차감 드립은 0 이상이어야 합니다").max(100_000),
  enabled: z.boolean(),
  isDefault: z.boolean(),
  sortOrder: z.number().int("정렬 순서는 정수여야 합니다").min(-100_000).max(100_000),
});

export async function updateModel(input: z.input<typeof modelSchema>): Promise<ActionResult> {
  if (!(await currentAdmin())) return fail("관리자만 사용할 수 있어요");
  const parsed = modelSchema.safeParse(input);
  if (!parsed.success) return fail(parsed.error.issues[0]?.message ?? "잘못된 입력입니다");
  const { id, ...values } = parsed.data;

  const [existing] = await db.select({ isDefault: aiModels.isDefault }).from(aiModels).where(eq(aiModels.id, id));
  if (!existing) return fail("모델을 찾을 수 없어요");
  if (values.isDefault && !values.enabled) return fail("기본 모델은 활성화되어 있어야 해요");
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
  if (!(await currentAdmin())) return fail("관리자만 사용할 수 있어요");
  try {
    const result = await syncVeniceModels({ addMissing: addMissing === true });
    refresh();
    return ok(result);
  } catch (err) {
    return fail(err instanceof Error ? err.message : "Venice 모델 동기화에 실패했어요");
  }
}

// ── 성인 인증 (본인인증 연동 전 임시 수단) ─────────────────────────────

const adultSchema = z.object({
  email: z.string().trim().toLowerCase().email("올바른 이메일을 입력하세요"),
  verified: z.boolean(),
});

export async function setAdultVerified(
  input: z.input<typeof adultSchema>,
): Promise<ActionResult<{ name: string; email: string; adultVerified: boolean }>> {
  if (!(await currentAdmin())) return fail("관리자만 사용할 수 있어요");
  const parsed = adultSchema.safeParse(input);
  if (!parsed.success) return fail(parsed.error.issues[0]?.message ?? "잘못된 입력입니다");
  const { email, verified } = parsed.data;

  const [row] = await db
    .update(user)
    // 인증을 해제하면 성인 콘텐츠 표시 설정도 함께 끈다.
    .set(verified ? { adultVerified: true } : { adultVerified: false, showAdult: false })
    .where(eq(sql`lower(${user.email})`, email))
    .returning({ name: user.name, email: user.email, adultVerified: user.adultVerified });
  if (!row) return fail("해당 이메일로 가입한 사용자가 없어요");
  return ok(row);
}
