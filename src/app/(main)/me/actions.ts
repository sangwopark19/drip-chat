"use server";

import { and, count, eq, ne } from "drizzle-orm";
import { refresh } from "next/cache";
import { after } from "next/server";
import { z } from "zod";
import { db } from "@/db";
import { personas, user } from "@/db/schema";
import {
  BIO_MAX,
  fullAge,
  isValidDate,
  MIN_SIGNUP_AGE,
  NICKNAME_MAX,
  PERSONA_AGE_MAX,
  PERSONA_DESCRIPTION_MAX,
  PERSONA_NAME_MAX,
  PERSONAS_MAX,
  PROFILE_DETAIL_MAX,
} from "@/components/me/limits";
import { fail, ok, type ActionResult } from "@/lib/actions/result";
import { checkBadges } from "@/lib/badges";
import { PAIRING_FILTERS } from "@/lib/pairing";
import { kstDay } from "@/lib/points";
import { getCurrentUser } from "@/lib/session";
import { isOwnUploadUrl } from "@/lib/storage";
import { queueStorageDeletion } from "@/lib/storage-cleanup";

const firstIssue = (error: z.ZodError) => error.issues[0]?.message ?? "잘못된 입력입니다";

// ── 프로필 ──────────────────────────────────────────────────────────────

const profileSchema = z.object({
  name: z
    .string()
    .trim()
    .min(1, "닉네임을 입력하세요")
    .max(NICKNAME_MAX, `닉네임은 ${NICKNAME_MAX}자 이하로 입력하세요`)
    .optional(),
  bio: z.string().trim().max(BIO_MAX, `소개는 ${BIO_MAX}자 이하로 입력하세요`).optional(),
  image: z.string().max(1000).nullable().optional(),
});

/** 닉네임·소개·프로필 이미지를 부분 수정한다. image: null 이면 이미지를 지운다. */
export async function updateProfile(input: z.input<typeof profileSchema>): Promise<ActionResult> {
  const current = await getCurrentUser();
  if (!current) return fail("로그인이 필요합니다");
  const parsed = profileSchema.safeParse(input);
  if (!parsed.success) return fail(firstIssue(parsed.error));
  const { name, bio, image } = parsed.data;
  // 업로드 API가 이 사용자에게 발급한 경로(로컬·S3·Supabase Storage)만 프로필 이미지로 허용한다.
  if (image && !isOwnUploadUrl(image, current.id)) return fail("업로드한 이미지만 사용할 수 있어요");

  const patch: Partial<typeof user.$inferInsert> = {};
  if (name !== undefined) patch.name = name;
  if (bio !== undefined) patch.bio = bio;
  if (image !== undefined) patch.image = image;
  if (Object.keys(patch).length === 0) return ok(undefined);

  await db.update(user).set(patch).where(eq(user.id, current.id));
  // 바꾸거나 지운 프로필 이미지는 정기 작업이 저장소에서 지운다.
  if (image !== undefined && current.image && current.image !== image) await queueStorageDeletion(db, [current.image]);
  refresh();
  return ok(undefined);
}

// ── 기본 프로필 (생년월일·성별·상세정보) ───────────────────────────────

const genderSchema = z.enum(["female", "male", ""]);

const basicInfoSchema = z.object({
  /** YYYY-MM-DD, null이면 지운다 */
  birthDate: z.string().nullable(),
  gender: genderSchema,
  profileDetail: z.string().trim().max(PROFILE_DETAIL_MAX, `상세정보는 ${PROFILE_DETAIL_MAX}자 이하로 입력하세요`),
});

export async function updateBasicInfo(input: z.input<typeof basicInfoSchema>): Promise<ActionResult> {
  const current = await getCurrentUser();
  if (!current) return fail("로그인이 필요합니다");
  const parsed = basicInfoSchema.safeParse(input);
  if (!parsed.success) return fail(firstIssue(parsed.error));
  const { birthDate, gender, profileDetail } = parsed.data;

  if (birthDate !== null) {
    const today = kstDay();
    if (!isValidDate(birthDate)) return fail("생년월일을 올바르게 입력해 주세요");
    if (birthDate > today || birthDate < "1900-01-01") return fail("생년월일을 올바르게 입력해 주세요");
    if (fullAge(birthDate, today) < MIN_SIGNUP_AGE) return fail(`만 ${MIN_SIGNUP_AGE}세 이상만 이용할 수 있어요`);
  }

  await db.update(user).set({ birthDate, gender, profileDetail }).where(eq(user.id, current.id));
  refresh();
  return ok(undefined);
}

// ── 콘텐츠 설정 ─────────────────────────────────────────────────────────

const settingsSchema = z.object({
  preferredPairing: z.enum(PAIRING_FILTERS),
  showAdult: z.boolean(),
});

export async function updateContentSettings(input: z.input<typeof settingsSchema>): Promise<ActionResult> {
  const current = await getCurrentUser();
  if (!current) return fail("로그인이 필요합니다");
  const parsed = settingsSchema.safeParse(input);
  if (!parsed.success) return fail("잘못된 설정입니다");
  if (parsed.data.showAdult && !current.adultVerified) return fail("성인 인증을 마친 계정만 켤 수 있어요");

  await db.update(user).set(parsed.data).where(eq(user.id, current.id));
  refresh();
  return ok(undefined);
}

/** 세이프티 필터: 성인작 보기만 바꾼다 (성인 인증 계정만 켤 수 있다) */
export async function updateShowAdult(showAdult: boolean): Promise<ActionResult> {
  const current = await getCurrentUser();
  if (!current) return fail("로그인이 필요합니다");
  if (typeof showAdult !== "boolean") return fail("잘못된 설정입니다");
  if (showAdult && !current.adultVerified) return fail("성인 인증을 마친 계정만 켤 수 있어요");

  await db.update(user).set({ showAdult }).where(eq(user.id, current.id));
  refresh();
  return ok(undefined);
}

// ── 페르소나 ────────────────────────────────────────────────────────────

const uuid = z.string().uuid();

const personaSchema = z.object({
  name: z.string().trim().min(1, "이름을 입력하세요").max(PERSONA_NAME_MAX, `이름은 ${PERSONA_NAME_MAX}자 이하로 입력하세요`),
  description: z.string().trim().max(PERSONA_DESCRIPTION_MAX, `설정은 ${PERSONA_DESCRIPTION_MAX}자 이하로 입력하세요`),
  gender: genderSchema.default(""),
  age: z.string().trim().max(PERSONA_AGE_MAX, `나이는 ${PERSONA_AGE_MAX}자 이하로 입력하세요`).default(""),
  isDefault: z.boolean().optional(),
});

export async function createPersona(input: z.input<typeof personaSchema>): Promise<ActionResult<{ id: string }>> {
  const current = await getCurrentUser();
  if (!current) return fail("로그인이 필요합니다");
  const parsed = personaSchema.safeParse(input);
  if (!parsed.success) return fail(firstIssue(parsed.error));

  const [{ value: existing }] = await db.select({ value: count() }).from(personas).where(eq(personas.userId, current.id));
  if (existing >= PERSONAS_MAX) return fail(`페르소나는 최대 ${PERSONAS_MAX}개까지 만들 수 있어요`);

  const { name, description, gender, age, isDefault = false } = parsed.data;
  const created = await db.transaction(async (tx) => {
    if (isDefault) await tx.update(personas).set({ isDefault: false }).where(eq(personas.userId, current.id));
    const [row] = await tx
      .insert(personas)
      .values({ userId: current.id, name, description, gender, age, isDefault })
      .returning({ id: personas.id });
    return row;
  });
  // 페르소나 3개째부터 '멀티 페르소나' 배지 조건을 확인한다.
  if (existing + 1 >= 3) after(() => checkBadges(current.id, "persona"));
  refresh();
  return ok({ id: created.id });
}

const updatePersonaSchema = personaSchema.extend({ id: uuid });

export async function updatePersona(input: z.input<typeof updatePersonaSchema>): Promise<ActionResult> {
  const current = await getCurrentUser();
  if (!current) return fail("로그인이 필요합니다");
  const parsed = updatePersonaSchema.safeParse(input);
  if (!parsed.success) return fail(firstIssue(parsed.error));

  const { id, name, description, gender, age, isDefault } = parsed.data;
  if (!(await ownsPersona(current.id, id))) return fail("페르소나를 찾을 수 없어요");

  await db.transaction(async (tx) => {
    if (isDefault) {
      await tx
        .update(personas)
        .set({ isDefault: false })
        .where(and(eq(personas.userId, current.id), ne(personas.id, id)));
    }
    await tx
      .update(personas)
      .set({ name, description, gender, age, ...(isDefault !== undefined ? { isDefault } : {}) })
      .where(and(eq(personas.id, id), eq(personas.userId, current.id)));
  });
  refresh();
  return ok(undefined);
}

export async function deletePersona(id: string): Promise<ActionResult> {
  const current = await getCurrentUser();
  if (!current) return fail("로그인이 필요합니다");
  if (!uuid.safeParse(id).success) return fail("잘못된 요청입니다");

  const removed = await db
    .delete(personas)
    .where(and(eq(personas.id, id), eq(personas.userId, current.id)))
    .returning({ id: personas.id });
  if (removed.length === 0) return fail("페르소나를 찾을 수 없어요");
  refresh();
  return ok(undefined);
}

/** 기본 페르소나 지정(또는 해제). 사용자당 기본 페르소나는 하나뿐이다. */
export async function setDefaultPersona(id: string, isDefault = true): Promise<ActionResult> {
  const current = await getCurrentUser();
  if (!current) return fail("로그인이 필요합니다");
  if (!uuid.safeParse(id).success || typeof isDefault !== "boolean") return fail("잘못된 요청입니다");
  if (!(await ownsPersona(current.id, id))) return fail("페르소나를 찾을 수 없어요");

  await db.transaction(async (tx) => {
    if (isDefault) await tx.update(personas).set({ isDefault: false }).where(eq(personas.userId, current.id));
    await tx
      .update(personas)
      .set({ isDefault })
      .where(and(eq(personas.id, id), eq(personas.userId, current.id)));
  });
  refresh();
  return ok(undefined);
}

async function ownsPersona(userId: string, id: string) {
  const [row] = await db
    .select({ id: personas.id })
    .from(personas)
    .where(and(eq(personas.id, id), eq(personas.userId, userId)));
  return Boolean(row);
}
