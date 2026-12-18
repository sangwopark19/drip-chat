import "server-only";
import { and, asc, desc, eq, gt, inArray, isNull, lte, ne, notInArray, or, sql, type SQL } from "drizzle-orm";
import { connection } from "next/server";
import { cache } from "react";
import { db } from "@/db";
import { banners, characters, characterTags, chatRooms, homeSections } from "@/db/schema";
import type { BannerType } from "@/lib/actions/admin-options";
import { isRetiredBanner } from "@/lib/banner-text";
import { HOME_PICK_SIZE, HOME_SECTION_MIN_ITEMS, kstDayStart, pickRising, RISING_POOL_SIZE, RISING_PUBLISHED_HOURS } from "@/lib/discover";
import { contestPicks } from "@/lib/contest-entries";
import { roomLine } from "@/lib/chat-list";
import { openingLine } from "@/lib/home-quote";
import { publicAssetText } from "@/lib/intro-design";
import { roomPreviewColumns } from "@/lib/queries/chats";
import {
  accessibleWhere,
  faceImageUrl,
  listableWhere,
  listCharacters,
  listFollowingCharacters,
  listLikedCharacters,
  NEW_CHARACTER_DAYS,
  pairingPreferenceOrder,
  pairingPreferenceWhere,
  rankCharacters,
  publicDescription,
  type CharacterCardData,
} from "@/lib/queries/characters";
import type { CurrentUser } from "@/lib/session";
import { activeStatusWindow } from "@/lib/status-window";

const SECTION_LIMIT = 15;
/** 홈 '추천' 대사 카드 수 */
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
  /** 카드에 좋아요 토글을 띄울지 (관심 캐릭터 섹션) */
  liked?: boolean;
  /** 카드에 순위 숫자를 붙일지 (TOP 10 섹션) */
  ranked?: boolean;
};

type SectionRow = typeof homeSections.$inferSelect;

/**
 * 섹션 kind별 조회 규칙. 알 수 없는 kind나 파라미터가 빠진 섹션은 null.
 * pairing은 방문자가 고른 관계 장르 선호다: 다른 커플링 작품만 빼고 고른 장르를 앞에 세운다(lib/pairing.ts pairingPreferenceOf).
 * 장르 인기 섹션(bl·hl·gl)만 그 장르로 거른다.
 */
function loadSection(row: SectionRow, viewer: CurrentUser | null, pairing: string, contestBoostIds: string[]): Promise<HomeSection | null> | null {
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
    case "boost":
      // 신작 런칭 부스트(정책안 v2.8 3.4): 운영자가 주간 선정으로 14일 켠 캐릭터
      return make("/new?sort=new", listCharacters({ ...base, boostedOnly: true, contestBoostIds, sort: "new" }), {
        description: contestBoostIds.length ? "공모전 신작과 운영팀이 고른 작품이에요" : "운영팀이 고른 이번 주 신작이에요",
      });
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

/** 운영자가 구성한 홈 섹션. 카드가 HOME_SECTION_MIN_ITEMS보다 적은 섹션은 숨긴다(신작 부스트와 공모전 기획전은 1장도 보인다) */
export async function getHomeSections(viewer: CurrentUser | null, pairing: string): Promise<HomeSection[]> {
  await connection();
  const [rows, { featured, boosted }] = await Promise.all([
    db.select().from(homeSections).where(eq(homeSections.active, true)).orderBy(asc(homeSections.sortOrder), asc(homeSections.createdAt)),
    contestPicks(new Date()),
  ]);
  const extra: Promise<HomeSection>[] = featured.map(async (f) => ({
    id: `contest-${f.tag}`,
    title: f.title,
    kind: "contest",
    items: await listCharacters({ viewer, preferPairing: pairing, ids: f.ids, sort: "popular", limit: SECTION_LIMIT }),
  }));
  if (boosted.length && !rows.some((r) => r.kind === "boost")) {
    extra.push(listCharacters({ viewer, preferPairing: pairing, ids: boosted, sort: "new", limit: SECTION_LIMIT })
      .then((items) => ({ id: "contest-boost", title: "신작 부스트", kind: "boost", items })));
  }
  const loaded = await Promise.all([
    ...extra,
    ...rows.filter((r) => r.kind !== "tag" || !featured.some((f) => f.tag === r.param))
      .map((r) => loadSection(r, viewer, pairing, boosted)),
  ]);
  return loaded.filter((s): s is HomeSection => Boolean(s && s.items.length >= (s.kind === "boost" || s.kind === "contest" ? 1 : HOME_SECTION_MIN_ITEMS)));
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

/** 홈 '최근 대화한 캐릭터' 카드: 이어서 대화할 방과 그 방의 마지막 대사 */
export type ResumeItem = {
  roomId: string;
  characterId: string;
  name: string;
  imageUrl: string | null;
  pairing: string;
  lastMessageAt: Date;
  /** 마지막 메시지에서 고른 한 줄 (lib/home-quote.ts resumeLine). 메시지가 없으면 빈 글 */
  line: string;
  /** line이 따옴표로 묶인 대사인지 (아니면 본문 앞부분) */
  quoted: boolean;
};

/**
 * 최근 대화한 캐릭터를 '이어하기' 카드로 읽는다: 캐릭터마다 가장 최근 방 하나와 그 방의 마지막 메시지.
 * 지금 볼 수 있는 캐릭터의 방만 고른다 (삭제·비공개·위반·성인 필터).
 */
export async function recentResumes(viewer: CurrentUser, limit = 8): Promise<ResumeItem[]> {
  await connection();
  const latest = await db
    .selectDistinctOn([chatRooms.characterId], { roomId: chatRooms.id, lastMessageAt: chatRooms.lastMessageAt })
    .from(chatRooms)
    .innerJoin(characters, eq(characters.id, chatRooms.characterId))
    .where(and(eq(chatRooms.userId, viewer.id), accessibleWhere(viewer)))
    .orderBy(chatRooms.characterId, desc(chatRooms.lastMessageAt));
  const picked = latest.sort((a, b) => b.lastMessageAt.getTime() - a.lastMessageAt.getTime()).slice(0, limit);
  if (!picked.length) return [];

  // 마지막 메시지는 고른 방(limit개)에서만 읽는다.
  const rows = await db
    .select({
      roomId: chatRooms.id,
      characterId: characters.id,
      name: characters.name,
      // 이어하기 카드는 마지막 대사를 말한 캐릭터를 보여 주므로 목록 표지가 아니라 대표 이미지(얼굴)를 쓴다.
      imageUrl: faceImageUrl,
      pairing: characters.pairing,
      lastMessageAt: chatRooms.lastMessageAt,
      ...roomPreviewColumns,
    })
    .from(chatRooms)
    .innerJoin(characters, eq(characters.id, chatRooms.characterId))
    .where(
      inArray(
        chatRooms.id,
        picked.map((p) => p.roomId),
      ),
    );
  return rows
    .sort((a, b) => b.lastMessageAt.getTime() - a.lastMessageAt.getTime())
    .map(({ lastMessage, lastRole, lastFormat, lastCommandName, characterSpeakers, characterStatusWindow, previewUserName, ...r }) => {
      const { mine, quoted, line } = roomLine(lastMessage, lastRole, {
        format: lastFormat,
        commandName: lastCommandName,
        cast: characterSpeakers?.map((m) => ({ name: String(m.name ?? ""), aliases: Array.isArray(m.aliases) ? m.aliases : [] })),
        characterName: r.name,
        statusWindow: Boolean(activeStatusWindow(characterStatusWindow)),
        names: { user: previewUserName || viewer.name || "나", char: r.name },
      });
      return { ...r, line: mine ? `나 · ${line}` : line, quoted };
    });
}

/** 홈에서 대사 한 줄을 크게 세우는 카드 (추천·순위 목록). quote가 없으면 화면이 소개 글을 보여 준다 */
export type QuotedCard = CharacterCardData & { quote: string | null };

/** 첫 시작 설정의 첫 대사를 이만큼만 읽는다 (대사 한 줄을 고르기에 충분한 앞부분) */
const FIRST_MESSAGE_HEAD = 2000;

/**
 * 카드에 대사 한 줄을 붙인다. 소개 글에 대사가 있으면 그것을 쓰고, 없는 캐릭터만 첫 대사(상세 화면에 공개되는 글)를 더 읽는다.
 * 넘긴 카드는 이미 노출 조건을 거친 목록이어야 한다.
 */
export async function withOpeningLines(cards: CharacterCardData[]): Promise<QuotedCard[]> {
  const quoted = cards.map((c) => ({ ...c, quote: openingLine(c) }));
  const missing = quoted.filter((c) => !c.quote).map((c) => c.id);
  if (!missing.length) return quoted;
  await connection();
  const rows = await db
    .select({
      id: characters.id,
      description: publicDescription,
      firstMessage: sql<string | null>`left(${characters.scenarios}->0->>'firstMessage', ${FIRST_MESSAGE_HEAD})`,
      hiddenUrls: sql<string[]>`array(select img->>'url' from jsonb_array_elements(${characters.images}) img
        where img->>'hidden' = 'true')`,
    })
    .from(characters)
    .where(inArray(characters.id, missing));
  // 목록에는 짧은 소개만 보낸다. 뒤쪽 인용문이 있으면 상세와 같은 대사를 고른다.
  const full = new Map(rows.map(r => [r.id, {
    description: r.description,
    firstMessage: publicAssetText(r.firstMessage ?? "", r.hiddenUrls.map(url => ({ url, hidden: true }))),
  }]));
  return quoted.map(c => c.quote ? c : { ...c, quote: openingLine({ ...c, ...full.get(c.id) }) });
}

/** 채팅 목록 빈 화면에서 첫 대화로 권하는 캐릭터 수 */
const FIRST_CHAT_PICKS = 3;

/**
 * 대화가 하나도 없는 사람에게 채팅 목록에서 권할 캐릭터 (대사 한 줄 포함).
 * '당신을 위한 추천'(recommendForUser)은 대화 기록이 있어야 고를 수 있으므로, 공식 작품을 인기순으로 먼저 고르고
 * 모자라면 인기 작품으로 채운다. 관계 장르 선호·노출 조건(성인 필터 포함)은 홈 섹션과 같다.
 */
export async function firstChatPicks(viewer: CurrentUser, pairing: string, limit = FIRST_CHAT_PICKS): Promise<QuotedCard[]> {
  const base = { viewer, preferPairing: pairing, sort: "popular" } as const;
  const official = await listCharacters({ ...base, officialOnly: true, limit });
  const rest =
    official.length < limit ? await listCharacters({ ...base, excludeIds: official.map((c) => c.id), limit: limit - official.length }) : [];
  return withOpeningLines([...official, ...rest]);
}

/** 홈의 개인화 섹션: 최근 대화는 이어하기 카드로, 추천은 대사 카드로 읽는다 */
export async function homePersonal(viewer: CurrentUser, pairing: string) {
  const [resumes, recommended, liked, following] = await Promise.all([
    recentResumes(viewer),
    recommendForUser(viewer, pairing, RECOMMEND_PICKS).then(withOpeningLines),
    listLikedCharacters(viewer, SECTION_LIMIT),
    listFollowingCharacters(viewer, { limit: SECTION_LIMIT, withinDays: 60 }),
  ]);
  return { resumes, recommended, liked, following };
}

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
