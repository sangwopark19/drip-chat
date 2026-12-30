import { currentRoomMode } from "@/lib/chat/room-mode";
import "server-only";
import { and, asc, desc, eq, gt, inArray, isNotNull, isNull, lte, ne, notInArray, or, sql, type SQL } from "drizzle-orm";
import { connection } from "next/server";
import { cache } from "react";
import { db } from "@/db";
import { banners, characters, characterTags, chatRooms, homeSections } from "@/db/schema";
import type { BannerType } from "@/lib/actions/admin-options";
import { isRetiredBanner } from "@/lib/banner-text";
import { FRESH_DAYS, HOME_PICK_SIZE, HOME_SECTION_MIN_ITEMS, kstDayStart, pickRising, RISING_POOL_SIZE, RISING_PUBLISHED_HOURS } from "@/lib/discover";
import { homeFreeReplies } from "@/lib/free-replies";
import { roomLastLine } from "@/lib/queries/chats";
import { homeSources } from "@/lib/queries/home-sources";
import {
  accessibleWhere,
  coverImageUrl,
  faceImageUrl,
  listableWhere,
  listCharacters,
  listFollowingCharacters,
  NEW_CHARACTER_DAYS,
  pairingPreferenceOrder,
  pairingPreferenceWhere,
  rankCharacters,
  type CharacterCardData,
} from "@/lib/queries/characters";
import type { CurrentUser } from "@/lib/session";

const SECTION_LIMIT = 15;
/** 홈 '추천' 표지 카드 수 */
const RECOMMEND_PICKS = 6;

export type HomeSectionKind =
  | "trending"
  | "popular"
  | "new"
  | "official"
  | "exclusive"
  | "boost"
  | "bl"
  | "hl"
  | "gl"
  | "category"
  | "tag"
  | "rising"
  | "male_today";

export type HomeSection = {
  id: string;
  title: string;
  kind: string;
  href?: string;
  /** 제목 아래 한 줄 안내 */
  description?: string;
  items: CharacterCardData[];
  /** 가로 줄에만 쓴다. '모든 작품'의 후보를 늘리지 않는다. */
  rowOnly?: boolean;
  /** 공모전 제목과 중복되는 응모 태그 */
  contestTag?: string;
  /** 관리자가 별도 편성할 수 있는 기획전. 제목·태그를 바꿔도 같은 행사다. */
  contestSlug?: string;
  /** 카드에 순위 숫자를 붙일지 (TOP 10 섹션) */
  ranked?: boolean;
};

type SectionRow = typeof homeSections.$inferSelect;

const BOOST_DESCRIPTION = `공개한 지 ${FRESH_DAYS}일이 안 된 신작과 공모전 신작, 운영팀이 고른 작품이에요`;

/** 이번 요청의 홈 편성 대상 (요청당 1회 조회) */
export const currentHomeSources = cache(async () => {
  await connection();
  return homeSources(new Date());
});

/**
 * 섹션 kind별 조회 규칙. 알 수 없는 kind나 파라미터가 빠진 섹션은 null.
 * pairing은 방문자가 고른 관계 장르 선호다: 다른 커플링 작품만 빼고 고른 장르를 앞에 세운다(lib/pairing.ts pairingPreferenceOf).
 * 장르 인기 섹션(bl·hl·gl)만 그 장르로 거른다.
 */
function loadSection(
  row: SectionRow, viewer: CurrentUser | null, pairing: string,
  sources: Awaited<ReturnType<typeof homeSources>>,
): Promise<HomeSection | null> | null {
  const base = { viewer, preferPairing: pairing, limit: SECTION_LIMIT } as const;
  const make = (href: string, items: Promise<CharacterCardData[]>, extra: Pick<HomeSection, "description" | "ranked"> = {}) =>
    items.then((list) => ({ id: row.id, title: row.title, kind: row.kind, href, items: list, ...extra }));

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
    case "boost": {
      const ids = sources.candidates.boost;
      return make("/new?sort=new", listCharacters({ ...base, ids, sort: "new", limit: ids.length }), {
        description: BOOST_DESCRIPTION,
      });
    }
    case "bl":
    case "hl":
    case "gl":
      // 다른 관계 장르를 고른 사용자에게는 숨긴다 (HL·GL을 고른 사용자에게는 BL 인기 섹션을 숨기는 식)
      if (pairing !== "all" && pairing !== row.kind) return null;
      return make(`/${row.kind}`, listCharacters({ viewer, pairing: row.kind, sort: "likes", limit: SECTION_LIMIT }));
    case "category":
      if (!row.param) return null;
      return make(`/category/${encodeURIComponent(row.param)}`, listCharacters({ ...base, categoryId: row.param, sort: "popular" }));
    case "tag":
      if (!row.param) return null;
      return make(`/tags/${encodeURIComponent(row.param)}`, listCharacters({ ...base, tag: row.param, sort: "popular" }));
    case "rising":
      // 공개 96시간 안의 신작 중 최근 하루 대화량 상위를 섞어 고른다. 대화가 있는 신작이 없으면 섹션을 숨긴다.
      return make(
        "/new?period=day",
        rankCharacters({ viewer, preferPairing: pairing, hours: 24, publishedWithinHours: RISING_PUBLISHED_HOURS, limit: RISING_POOL_SIZE }).then((rows) =>
          pickRising(rows),
        ),
        { description: `공개 ${RISING_PUBLISHED_HOURS / 24}일 안의 신작 중 최근 하루 대화가 몰린 캐릭터예요` },
      );
    case "male_today":
      // GL을 고른 사람에게는 남자 캐릭터 순위를 보여 주지 않는다 (이전에는 GL 필터에 남자 캐릭터가 없어 비어서 숨겨졌다)
      if (pairing === "gl") return null;
      // 한국 시간 오늘 0시부터의 대화량순. 오늘 대화가 같으면(자정 직후 등) 누적 대화 수로 채운다.
      return make(
        "/ranking?period=day",
        rankCharacters({ viewer, preferPairing: pairing, hours: null, since: kstDayStart(), maleLead: true, limit: HOME_PICK_SIZE }),
        { description: "오늘 0시부터 대화가 많은 남자 캐릭터예요. 오늘 대화가 같으면 누적 대화 수로 정해요", ranked: true },
      );
    default:
      return null;
  }
}

/** 운영자가 구성한 홈 가로 줄. 공식·아른 온리·부스트·기획전은 한 편부터, 나머지는 HOME_SECTION_MIN_ITEMS부터 보인다. */
export async function getHomeSections(viewer: CurrentUser | null, pairing: string): Promise<HomeSection[]> {
  const sources = await currentHomeSources();
  const { rows, featured, candidates: { boost: boosted } } = sources;
  const extra: Promise<HomeSection>[] = featured.map(async (f) => ({
    id: `contest-${f.tag}`,
    title: f.title,
    kind: "contest",
    contestSlug: f.slug,
    contestTag: f.tag,
    href: `/tags/${encodeURIComponent(f.tag)}`,
    items: await listCharacters({ viewer, preferPairing: pairing, ids: f.ids, sort: "popular", limit: f.ids.length }),
  }));
  if (boosted.length && !rows.some((r) => r.kind === "boost")) {
    extra.push(listCharacters({ viewer, preferPairing: pairing, ids: boosted, sort: "new", limit: boosted.length })
      .then((items) => ({ id: "contest-boost", title: "신작 부스트", kind: "boost", description: BOOST_DESCRIPTION, items })));
  }
  // 운영자가 아른 온리를 따로 편성하지 않아도 작품이 있으면 한 줄을 둔다.
  if (!rows.some(row => row.kind === "exclusive")) {
    extra.push(listCharacters({ viewer, preferPairing: pairing, exclusiveOnly: true, sort: "popular", limit: SECTION_LIMIT })
      .then(items => ({ kind: "exclusive", id: "exclusive", rowOnly: true, title: "아른 온리", href: "/drip-only", items })));
  }
  const loaded = await Promise.all([
    ...extra,
    ...rows.filter((r) => r.kind !== "tag" || !featured.some((f) => f.tag === r.param))
      .map((r) => loadSection(r, viewer, pairing, sources)),
  ]);
  return loaded.filter((s): s is HomeSection =>
    !!s && s.items.length >= (["official", "exclusive", "boost", "contest"].includes(s.kind) ? 1 : HOME_SECTION_MIN_ITEMS));
}

// ── 개인화 섹션 ─────────────────────────────────────────────────────────

/**
 * 당신을 위한 추천: 최근 대화한 캐릭터들의 태그·카테고리와 많이 겹치는 인기 캐릭터.
 * 이미 대화한 캐릭터는 뺀다. 대화 기록이 없으면 빈 배열.
 */
export async function recommendForUser(viewer: CurrentUser, pairing: string, limit = SECTION_LIMIT): Promise<CharacterCardData[]> {
  await connection();
  const recent = await db
    .select({ id: chatRooms.characterId })
    .from(chatRooms)
    .innerJoin(characters, eq(chatRooms.characterId, characters.id))
    .where(and(eq(chatRooms.userId, viewer.id), currentRoomMode(viewer.id), listableWhere(viewer)))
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

  const chatted = db.select({ id: chatRooms.characterId }).from(chatRooms).where(and(eq(chatRooms.userId, viewer.id), currentRoomMode(viewer.id)));
  const where: (SQL | undefined)[] = [
    listableWhere(viewer),
    notInArray(characters.id, chatted),
    ne(characters.creatorId, viewer.id),
    sql`${score} > 0`,
  ];
  where.push(pairingPreferenceWhere(pairing));

  const rows = await db
    .select({ id: characters.id })
    .from(characters)
    .leftJoin(tagMatches, eq(tagMatches.characterId, characters.id))
    .where(and(...where))
    // 고른 관계 장르 작품을 먼저 채우고, 커플링 없음 작품은 그 뒤에 둔다(개수를 자르기 전에 정렬한다).
    .orderBy(...pairingPreferenceOrder(pairing), desc(score), desc(characters.chatCount))
    .limit(limit);
  if (!rows.length) return [];

  // 카드 데이터는 공통 조회로 읽고, 추천 점수 순서를 유지한다.
  const order = new Map(rows.map((r, i) => [r.id, i]));
  const cards = await listCharacters({ viewer, ids: rows.map((r) => r.id), limit });
  return cards.sort((a, b) => (order.get(a.id) ?? 0) - (order.get(b.id) ?? 0));
}

/** 최근 작품마다 한 방만 노출한다. 고정한 방이 있으면 그중 가장 최근 방을 우선한다. 미리보기에 불필요한 대화 원문·설정 전체는 읽지 않는다. */
export async function recentResumes(viewer: CurrentUser, limit = 8, excludeIds: string[] = []) {
  await connection();
  const recent = db
    .selectDistinctOn([chatRooms.characterId], {
      roomId: chatRooms.id,
      characterId: chatRooms.characterId,
      resumeHint: chatRooms.resumeHint,
      name: characters.name,
      imageUrl: faceImageUrl.as("resume_image"),
      coverUrl: coverImageUrl.as("resume_cover"),
      lastMessageAt: chatRooms.lastMessageAt,
      title: chatRooms.title,
      scenario: sql<string | null>`${characters.scenarios} -> ${chatRooms.scenarioIndex} ->> 'title'`.as("resume_scenario"),
    })
    .from(chatRooms)
    .innerJoin(characters, eq(characters.id, chatRooms.characterId))
    .where(and(eq(chatRooms.userId, viewer.id), currentRoomMode(viewer.id), accessibleWhere(viewer),
      excludeIds.length ? notInArray(characters.id, excludeIds) : undefined))
    .orderBy(chatRooms.characterId, desc(isNotNull(chatRooms.resumeHint)), desc(chatRooms.lastMessageAt), desc(chatRooms.id))
    .as("recent");
  return db.select().from(recent).orderBy(desc(isNotNull(recent.resumeHint)), desc(recent.lastMessageAt), desc(recent.roomId)).limit(limit);
}

export type ResumeItem = Awaited<ReturnType<typeof recentResumes>>[number];

/** 채팅 목록과 마이에서 새 대화로 권하는 작품 수 */
const FIRST_CHAT_PICKS = 6;

/**
 * 채팅 목록과 마이에서 새로 대화해 보라고 권할 작품. 이미 대화한 작품(excludeIds)은 뺀다.
 * '오늘의 추천'(recommendForUser)은 대화 기록이 있어야 고를 수 있으므로, 공식 작품을 인기순으로 먼저 고르고
 * 모자라면 인기 작품으로 채운다. 관계 장르 선호·노출 조건(성인 필터 포함)은 홈 섹션과 같다.
 */
export async function firstChatPicks(viewer: CurrentUser, pairing: string, excludeIds: string[] = [], limit = FIRST_CHAT_PICKS): Promise<CharacterCardData[]> {
  const base = { viewer, preferPairing: pairing, sort: "popular" } as const;
  const official = await listCharacters({ ...base, officialOnly: true, excludeIds, limit });
  const rest = official.length < limit
    ? await listCharacters({ ...base, excludeIds: [...excludeIds, ...official.map((c) => c.id)], limit: limit - official.length }) : [];
  return [...official, ...rest];
}

/** 홈의 개인화: 가장 최근 대화는 이어하기 한 줄로, 추천과 팔로잉 신작은 가로 줄로 읽는다 */
export async function homePersonal(viewer: CurrentUser, pairing: string, later: string[]) {
  const latest = recentResumes(viewer, 1, later).then(([room]) => room ?? null);
  const [resume, lead, recommended, following] = await Promise.all([
    latest,
    latest.then((room) => (room ? resumeLead(viewer, room.roomId) : null)),
    recommendForUser(viewer, pairing, RECOMMEND_PICKS),
    listFollowingCharacters(viewer, { limit: SECTION_LIMIT, withinDays: 60 }),
  ]);
  return { resume, lead, recommended, following };
}

/** 이어하기 한 줄의 마지막 대사와 오늘 남은 무료 답변 */
async function resumeLead(viewer: CurrentUser, roomId: string) {
  const [last, free] = await Promise.all([roomLastLine(viewer, roomId), homeFreeReplies(viewer)]);
  return { last, free };
}

export type ResumeLead = Awaited<ReturnType<typeof resumeLead>>;

// ── 배너 ────────────────────────────────────────────────────────────────

/** 노출 기간 안의 활성 배너 (요청당 1회 조회) */
const getActiveBanners = cache(async () => {
  await connection();
  const now = new Date();
  const rows = await db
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
  return rows.filter((b) => !isRetiredBanner(b));
});

export async function getBanners(type: BannerType) {
  const rows = await getActiveBanners();
  return rows.filter((b) => (b.type || "hero") === type);
}
