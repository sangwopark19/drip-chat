"use server";

import { asc, eq } from "drizzle-orm";
import { refresh } from "next/cache";
import { z } from "zod";
import { db } from "@/db";
import { banners, coupons, homeSections, notices } from "@/db/schema";
import { bannerTitleIssue } from "@/lib/banner-text";
import { CHARGE_GIFT_DEFAULT_DAYS, COUPON_KINDS } from "@/lib/coupon-gifts";
import { isSeedImagePath } from "@/lib/seed-images";
import { normalizeTag } from "@/lib/validation/character";
import { currentAdmin, firstIssue, NOT_ADMIN } from "./admin-guard";
import { BANNER_TYPES, HOME_SECTION_KINDS, NOTICE_CATEGORIES } from "./admin-options";
import { fail, ok, type ActionResult } from "./result";


const uuid = z.string().uuid();
/** 클라이언트가 보낸 ISO 시각 (빈 값은 null) */
const isoDate = z.iso.datetime({ offset: true, message: "날짜 형식이 올바르지 않아요" }).nullable();
const toDate = (v: string | null | undefined) => (v ? new Date(v) : null);
const imageUrl = z
  .string()
  .trim()
  .max(1000, "이미지 주소가 너무 길어요")
  // 시드 배너(/seed/banners/)는 정적 파일이라 그대로 다시 저장할 수 있어야 한다.
  .refine((url) => url.startsWith("/files/") || url.startsWith("https://") || isSeedImagePath(url), "업로드한 이미지만 쓸 수 있어요");
const href = z
  .string()
  .trim()
  .min(1, "링크를 입력하세요")
  .max(500, "링크가 너무 길어요")
  .refine((v) => (v.startsWith("/") && !v.startsWith("//")) || v.startsWith("https://"), "링크는 /로 시작하는 경로나 https:// 주소여야 해요");
const sortOrder = z.number().int("정렬 순서는 정수여야 해요").min(-100_000).max(100_000);

// ── 공지 ────────────────────────────────────────────────────────────────

const noticeSchema = z.object({
  id: uuid.optional(),
  category: z.enum(NOTICE_CATEGORIES),
  title: z.string().trim().min(1, "제목을 입력하세요").max(100, "제목은 100자 이하로 입력하세요"),
  body: z.string().trim().min(1, "내용을 입력하세요").max(20_000, "내용은 2만 자 이하로 입력하세요"),
  pinned: z.boolean(),
  published: z.boolean(),
  publishedAt: isoDate,
});

export async function saveNotice(input: z.input<typeof noticeSchema>): Promise<ActionResult<{ id: string }>> {
  if (!(await currentAdmin())) return fail(NOT_ADMIN);
  const parsed = noticeSchema.safeParse(input);
  if (!parsed.success) return fail(firstIssue(parsed.error));
  const { id, publishedAt, ...values } = parsed.data;
  const at = toDate(publishedAt) ?? new Date();
  if (id) {
    const [row] = await db
      .update(notices)
      .set({ ...values, publishedAt: at })
      .where(eq(notices.id, id))
      .returning({ id: notices.id });
    if (!row) return fail("공지를 찾을 수 없어요");
    refresh();
    return ok(row);
  }
  const [row] = await db
    .insert(notices)
    .values({ ...values, publishedAt: at })
    .returning({ id: notices.id });
  refresh();
  return ok(row);
}

export async function deleteNotice(id: string): Promise<ActionResult> {
  if (!(await currentAdmin())) return fail(NOT_ADMIN);
  if (!uuid.safeParse(id).success) return fail("잘못된 요청입니다");
  await db.delete(notices).where(eq(notices.id, id));
  refresh();
  return ok(undefined);
}

// ── 배너 ────────────────────────────────────────────────────────────────

const bannerSchema = z
  .object({
    id: uuid.optional(),
    type: z.enum(BANNER_TYPES),
    label: z.string().trim().max(20, "라벨은 20자 이하로 입력하세요"),
    title: z.string().trim().max(80, "제목은 80자 이하로 입력하세요"),
    subtitle: z.string().trim().max(120, "부제는 120자 이하로 입력하세요"),
    imageUrl: imageUrl.nullable(),
    href,
    tags: z.array(z.string()).max(5, "태그는 5개까지 넣을 수 있어요"),
    startsAt: isoDate,
    endsAt: isoDate,
    sortOrder,
    active: z.boolean(),
  })
  .superRefine((v, ctx) => {
    const issue = bannerTitleIssue(v);
    if (issue) ctx.addIssue({ code: "custom", path: ["title"], message: issue });
  })
  .refine((v) => !v.startsAt || !v.endsAt || new Date(v.startsAt) < new Date(v.endsAt), "종료 시각은 시작 시각보다 뒤여야 해요");

export async function saveBanner(input: z.input<typeof bannerSchema>): Promise<ActionResult> {
  if (!(await currentAdmin())) return fail(NOT_ADMIN);
  const parsed = bannerSchema.safeParse(input);
  if (!parsed.success) return fail(firstIssue(parsed.error));
  const { id, startsAt, endsAt, tags, ...rest } = parsed.data;
  const values = {
    ...rest,
    tags: [...new Set(tags.map(normalizeTag).filter(Boolean))],
    startsAt: toDate(startsAt),
    endsAt: toDate(endsAt),
  };
  if (id) {
    const [row] = await db.update(banners).set(values).where(eq(banners.id, id)).returning({ id: banners.id });
    if (!row) return fail("배너를 찾을 수 없어요");
  } else {
    await db.insert(banners).values(values);
  }
  refresh();
  return ok(undefined);
}

export async function setBannerActive(id: string, active: boolean): Promise<ActionResult> {
  if (!(await currentAdmin())) return fail(NOT_ADMIN);
  if (!uuid.safeParse(id).success) return fail("잘못된 요청입니다");
  await db
    .update(banners)
    .set({ active: Boolean(active) })
    .where(eq(banners.id, id));
  refresh();
  return ok(undefined);
}

export async function deleteBanner(id: string): Promise<ActionResult> {
  if (!(await currentAdmin())) return fail(NOT_ADMIN);
  if (!uuid.safeParse(id).success) return fail("잘못된 요청입니다");
  await db.delete(banners).where(eq(banners.id, id));
  refresh();
  return ok(undefined);
}

// ── 홈 섹션 ─────────────────────────────────────────────────────────────

const sectionSchema = z
  .object({
    id: uuid.optional(),
    title: z.string().trim().min(1, "섹션 제목을 입력하세요").max(40, "섹션 제목은 40자 이하로 입력하세요"),
    kind: z.enum(HOME_SECTION_KINDS),
    param: z.string().trim().max(60),
    active: z.boolean(),
  })
  .refine((v) => (v.kind !== "category" && v.kind !== "tag") || v.param.length > 0, "카테고리나 태그를 지정하세요");

export async function saveHomeSection(input: z.input<typeof sectionSchema>): Promise<ActionResult> {
  if (!(await currentAdmin())) return fail(NOT_ADMIN);
  const parsed = sectionSchema.safeParse(input);
  if (!parsed.success) return fail(firstIssue(parsed.error));
  const { id, kind, ...rest } = parsed.data;
  const param = kind === "tag" ? normalizeTag(rest.param) : kind === "category" ? rest.param : "";
  if (id) {
    const [row] = await db
      .update(homeSections)
      .set({ ...rest, kind, param })
      .where(eq(homeSections.id, id))
      .returning({ id: homeSections.id });
    if (!row) return fail("섹션을 찾을 수 없어요");
  } else {
    const list = await db.select({ sortOrder: homeSections.sortOrder }).from(homeSections);
    const next = list.reduce((m, s) => Math.max(m, s.sortOrder), 0) + 10;
    await db.insert(homeSections).values({ ...rest, kind, param, sortOrder: next });
  }
  refresh();
  return ok(undefined);
}

export async function setHomeSectionActive(id: string, active: boolean): Promise<ActionResult> {
  if (!(await currentAdmin())) return fail(NOT_ADMIN);
  if (!uuid.safeParse(id).success) return fail("잘못된 요청입니다");
  await db
    .update(homeSections)
    .set({ active: Boolean(active) })
    .where(eq(homeSections.id, id));
  refresh();
  return ok(undefined);
}

/** 한 칸 위/아래로 옮긴다. 순서는 10 단위로 다시 매긴다. */
export async function moveHomeSection(id: string, direction: -1 | 1): Promise<ActionResult> {
  if (!(await currentAdmin())) return fail(NOT_ADMIN);
  if (!uuid.safeParse(id).success || (direction !== -1 && direction !== 1)) return fail("잘못된 요청입니다");
  const list = await db
    .select({ id: homeSections.id })
    .from(homeSections)
    .orderBy(asc(homeSections.sortOrder), asc(homeSections.createdAt));
  const index = list.findIndex((s) => s.id === id);
  const swap = index + direction;
  if (index < 0 || swap < 0 || swap >= list.length) return ok(undefined);
  [list[index], list[swap]] = [list[swap], list[index]];
  await db.transaction(async (tx) => {
    for (const [i, s] of list.entries()) await tx.update(homeSections).set({ sortOrder: (i + 1) * 10 }).where(eq(homeSections.id, s.id));
  });
  refresh();
  return ok(undefined);
}

export async function deleteHomeSection(id: string): Promise<ActionResult> {
  if (!(await currentAdmin())) return fail(NOT_ADMIN);
  if (!uuid.safeParse(id).success) return fail("잘못된 요청입니다");
  await db.delete(homeSections).where(eq(homeSections.id, id));
  refresh();
  return ok(undefined);
}

// ── 쿠폰 ────────────────────────────────────────────────────────────────

const couponSchema = z
  .object({
    code: z
      .string()
      .trim()
      .toUpperCase()
      .regex(/^[A-Z0-9_-]{4,32}$/, "쿠폰 코드는 영문 대문자·숫자·-·_ 4~32자로 입력하세요"),
    title: z.string().trim().min(1, "쿠폰 이름을 입력하세요").max(60, "쿠폰 이름은 60자 이하로 입력하세요"),
    kind: z.enum(COUPON_KINDS).default("grant"),
    reward: z.number().int("보상은 정수여야 해요").min(0).max(10_000_000),
    maxBonus: z.number().int("최대 선물은 정수여야 해요").min(1, "최대 선물은 1 이상이어야 해요").max(1_000_000).nullable().default(null),
    bonusExpiresDays: z.number().int().min(1, "유효기간은 1일 이상이어야 해요").max(3650).nullable(),
    maxRedemptions: z.number().int().min(1, "최대 사용 수는 1 이상이어야 해요").max(10_000_000).nullable(),
    startsAt: isoDate,
    endsAt: isoDate,
  })
  .refine((v) => !v.startsAt || !v.endsAt || new Date(v.startsAt) < new Date(v.endsAt), "종료 시각은 시작 시각보다 뒤여야 해요")
  .refine((v) => v.kind !== "grant" || v.reward >= 1, "보상은 1 이상이어야 해요")
  // 충전 2배는 기간 안의 충전에만 붙으므로 끝나는 때가 있어야 한다.
  .refine((v) => v.kind !== "charge_double" || Boolean(v.endsAt), "충전 2배 쿠폰은 종료 시각을 넣어야 해요")
  .transform((v) => (v.kind === "charge_double" ? { ...v, reward: 0, bonusExpiresDays: v.bonusExpiresDays ?? CHARGE_GIFT_DEFAULT_DAYS } : { ...v, maxBonus: null }));

export async function createCoupon(input: z.input<typeof couponSchema>): Promise<ActionResult<{ code: string }>> {
  if (!(await currentAdmin())) return fail(NOT_ADMIN);
  const parsed = couponSchema.safeParse(input);
  if (!parsed.success) return fail(firstIssue(parsed.error));
  const { startsAt, endsAt, ...values } = parsed.data;
  const inserted = await db
    .insert(coupons)
    .values({ ...values, startsAt: toDate(startsAt), endsAt: toDate(endsAt) })
    .onConflictDoNothing()
    .returning({ code: coupons.code });
  if (!inserted.length) return fail("이미 있는 쿠폰 코드예요");
  refresh();
  return ok(inserted[0]);
}

export async function setCouponActive(code: string, active: boolean): Promise<ActionResult> {
  if (!(await currentAdmin())) return fail(NOT_ADMIN);
  if (!z.string().min(1).max(32).safeParse(code).success) return fail("잘못된 요청입니다");
  const [row] = await db
    .update(coupons)
    .set({ active: Boolean(active) })
    .where(eq(coupons.code, code))
    .returning({ code: coupons.code });
  if (!row) return fail("쿠폰을 찾을 수 없어요");
  refresh();
  return ok(undefined);
}
