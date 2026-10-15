import "server-only";
import { and, asc, desc, eq, gt, inArray, isNull, lte, ne, notInArray, or, sql, type SQL } from "drizzle-orm";
import { connection } from "next/server";
import { cache } from "react";
import { db } from "@/db";
import { banners, characters, characterTags, chatRooms, homeSections, user } from "@/db/schema";
import {
  accessibleWhere,
  cardColumns,
  listableWhere,
  listCharacters,
  listFollowingCharacters,
  listLikedCharacters,
  NEW_CHARACTER_DAYS,
  type CharacterCardData,
} from "@/lib/queries/characters";
import type { CurrentUser } from "@/lib/session";

const SECTION_LIMIT = 15;

export type HomeSectionKind =
  | "trending"
  | "popular"
  | "new"
  | "official"
  | "exclusive"
  | "female"
  | "male"
  | "category"
  | "tag";

export type HomeSection = {
  id: string;
  title: string;
  kind: string;
  href?: string;
  items: CharacterCardData[];
  /** 카드에 좋아요 토글을 띄울지 (관심 캐릭터 섹션) */
  liked?: boolean;
};

type SectionRow = typeof homeSections.$inferSelect;

/** 섹션 kind별 조회 규칙. 알 수 없는 kind나 파라미터가 빠진 섹션은 null */
function loadSection(row: SectionRow, viewer: CurrentUser | null, gender: string): Promise<HomeSection | null> | null {
  const base = { viewer, gender, limit: SECTION_LIMIT } as const;
  const make = (href: string, items: Promise<CharacterCardData[]>) =>
    items.then((list) => ({ id: row.id, title: row.title, kind: row.kind, href, items: list }));

  switch (row.kind as HomeSectionKind) {
    case "trending":
      return make("/new", listCharacters({ ...base, publishedWithinDays: NEW_CHARACTER_DAYS, sort: "popular" }));
    case "popular":
      return make("/ranking", listCharacters({ ...base, sort: "popular" }));
    case "new":
      return make("/new?sort=new", listCharacters({ ...base, sort: "new" }));
    case "official":
      return make("/official", listCharacters({ ...base, officialOnly: true, sort: "popular" }));
    case "exclusive":
      return make("/drip-only", listCharacters({ ...base, exclusiveOnly: true, sort: "popular" }));
    case "female":
      // 남성향을 고른 사용자에게는 여성향 TOP을 숨긴다 (반대도 같음)
      if (gender === "male") return null;
      return make("/ranking?gender=female", listCharacters({ viewer, gender: "female", sort: "likes", limit: SECTION_LIMIT }));
    case "male":
      if (gender === "female") return null;
      return make("/ranking?gender=male", listCharacters({ viewer, gender: "male", sort: "likes", limit: SECTION_LIMIT }));
    case "category":
      if (!row.param) return null;
      return make(`/category/${encodeURIComponent(row.param)}`, listCharacters({ ...base, categoryId: row.param, sort: "popular" }));
    case "tag":
      if (!row.param) return null;
      return make(`/tags/${encodeURIComponent(row.param)}`, listCharacters({ ...base, tag: row.param, sort: "popular" }));
    default:
      return null;
  }
}

/** 운영자가 구성한 홈 섹션 (빈 섹션 제외) */
export async function getHomeSections(viewer: CurrentUser | null, gender: string): Promise<HomeSection[]> {
  await connection();
  const rows = await db
    .select()
    .from(homeSections)
    .where(eq(homeSections.active, true))
    .orderBy(asc(homeSections.sortOrder), asc(homeSections.createdAt));
  const loaded = await Promise.all(rows.map((r) => loadSection(r, viewer, gender)));
  return loaded.filter((s): s is HomeSection => Boolean(s && s.items.length));
}

// ── 개인화 섹션 ─────────────────────────────────────────────────────────

/** 최근 대화한 캐릭터 (캐릭터별 마지막 대화 순) */
export async function recentChatCharacters(viewer: CurrentUser, limit = SECTION_LIMIT): Promise<CharacterCardData[]> {
  await connection();
  return db
    .select(cardColumns)
    .from(chatRooms)
    .innerJoin(characters, eq(characters.id, chatRooms.characterId))
    .innerJoin(user, eq(user.id, characters.creatorId))
    .where(and(eq(chatRooms.userId, viewer.id), accessibleWhere(viewer)))
    .groupBy(characters.id, user.id)
    .orderBy(desc(sql`max(${chatRooms.lastMessageAt})`))
    .limit(limit);
}

/**
 * 당신을 위한 추천: 최근 대화한 캐릭터들의 태그·카테고리와 많이 겹치는 인기 캐릭터.
 * 이미 대화한 캐릭터는 뺀다. 대화 기록이 없으면 빈 배열.
 */
export async function recommendForUser(viewer: CurrentUser, gender: string, limit = SECTION_LIMIT): Promise<CharacterCardData[]> {
  await connection();
  const recent = await db
    .select({ id: chatRooms.characterId })
    .from(chatRooms)
    .where(eq(chatRooms.userId, viewer.id))
    .groupBy(chatRooms.characterId)
    .orderBy(desc(sql`max(${chatRooms.lastMessageAt})`))
    .limit(20);
  if (!recent.length) return [];
  const recentIds = recent.map((r) => r.id);

  const [tagRows, categoryRows] = await Promise.all([
    db
      .select({ tagId: characterTags.tagId, weight: sql<number>`count(*)::int` })
      .from(characterTags)
      .where(inArray(characterTags.characterId, recentIds))
      .groupBy(characterTags.tagId)
      .orderBy(desc(sql`count(*)`))
      .limit(30),
    db
      .selectDistinct({ id: characters.categoryId })
      .from(characters)
      .where(inArray(characters.id, recentIds)),
  ]);
  const tagIds = tagRows.map((t) => t.tagId);
  const categoryIds = categoryRows.map((c) => c.id).filter((id): id is string => Boolean(id));
  if (!tagIds.length && !categoryIds.length) return [];

  // 태그 일치 수는 캐릭터별로 한 번만 집계해 붙인다 (WHERE·ORDER BY에서 상관 서브쿼리를 반복하지 않도록).
  const tagMatches = db
    .select({ characterId: characterTags.characterId, n: sql<number>`count(*)::int`.as("n") })
    .from(characterTags)
    .where(inArray(characterTags.tagId, tagIds))
    .groupBy(characterTags.characterId)
    .as("tag_matches");
  const categoryScore = categoryIds.length
    ? sql<number>`(case when ${inArray(characters.categoryId, categoryIds)} then 2 else 0 end)`
    : sql<number>`0`;
  const score = sql<number>`(coalesce(${tagMatches.n}, 0) + ${categoryScore})`;

  const chatted = db.select({ id: chatRooms.characterId }).from(chatRooms).where(eq(chatRooms.userId, viewer.id));
  const where: (SQL | undefined)[] = [
    listableWhere(viewer),
    notInArray(characters.id, chatted),
    ne(characters.creatorId, viewer.id),
    sql`${score} > 0`,
  ];
  if (gender !== "all") where.push(or(eq(characters.targetGender, gender), eq(characters.targetGender, "all")));

  const rows = await db
    .select({ id: characters.id })
    .from(characters)
    .leftJoin(tagMatches, eq(tagMatches.characterId, characters.id))
    .where(and(...where))
    .orderBy(desc(score), desc(characters.chatCount))
    .limit(limit);
  if (!rows.length) return [];

  // 카드 데이터는 공통 조회로 읽고, 추천 점수 순서를 유지한다.
  const order = new Map(rows.map((r, i) => [r.id, i]));
  const cards = await listCharacters({ viewer, ids: rows.map((r) => r.id), limit });
  return cards.sort((a, b) => (order.get(a.id) ?? 0) - (order.get(b.id) ?? 0));
}

export async function personalSections(viewer: CurrentUser, gender: string) {
  const [recent, recommended, liked, following] = await Promise.all([
    recentChatCharacters(viewer),
    recommendForUser(viewer, gender),
    listLikedCharacters(viewer, SECTION_LIMIT),
    listFollowingCharacters(viewer, { limit: SECTION_LIMIT, withinDays: 60 }),
  ]);
  return { recent, recommended, liked, following };
}

// ── 배너 ────────────────────────────────────────────────────────────────

export type BannerType = "hero" | "strip" | "popup";

/** 노출 기간 안의 활성 배너 (요청당 1회 조회) */
export const getActiveBanners = cache(async () => {
  await connection();
  const now = new Date();
  return db
    .select({
      id: banners.id,
      label: banners.label,
      title: banners.title,
      subtitle: banners.subtitle,
      imageUrl: banners.imageUrl,
      href: banners.href,
      tags: banners.tags,
      type: banners.type,
    })
    .from(banners)
    .where(
      and(
        eq(banners.active, true),
        or(isNull(banners.startsAt), lte(banners.startsAt, now)),
        or(isNull(banners.endsAt), gt(banners.endsAt, now)),
      ),
    )
    .orderBy(asc(banners.sortOrder), desc(banners.createdAt));
});

export async function getBanners(type: BannerType) {
  const rows = await getActiveBanners();
  return rows.filter((b) => (b.type || "hero") === type);
}
