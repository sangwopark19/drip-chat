import "server-only";
import { and, desc, eq, gt, gte, ilike, inArray, ne, notInArray, or, sql, type SQL } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { connection } from "next/server";
import { db } from "@/db";
import {
  categories,
  characters,
  characterTags,
  chatRooms,
  contentBlocks,
  follows,
  likes,
  messages,
  tags,
  user,
  type Character,
} from "@/db/schema";
import { notBlockedWork } from "@/lib/access/blocks";
import type { Collection } from "@/lib/genre";
import { publicLikeCount } from "@/lib/like-counts";
import { pairingPreferenceOf, pairingsFor } from "@/lib/pairing";
import { maleLeadWhere } from "@/lib/queries/male-lead";
import { canSeeAdult, type CurrentUser } from "@/lib/session";

export type CharacterCardData = {
  id: string;
  name: string;
  description: string;
  /** 한 줄 소개 (비어 있으면 카드는 소개를 쓴다, cardBlurb) */
  tagline: string;
  imageUrl: string | null;
  chatCount: number;
  likeCount: number;
  isAdult: boolean;
  isOfficial: boolean;
  /** 드립 온리(단독 공개) 작품 */
  isExclusive: boolean;
  /** 관계 장르 (lib/pairing.ts) */
  pairing: string;
  publishedAt: Date | null;
  creatorId: string;
  creatorName: string;
  tags: string[];
};

/** 신작 기준: 공개 후 N일 */
export const NEW_CHARACTER_DAYS = 30;

const tagNames = sql<string[]>`coalesce((
  select array_agg(${tags.name} order by ${characterTags.sortOrder})
  from ${characterTags} join ${tags} on ${tags.id} = ${characterTags.tagId}
  where ${characterTags.characterId} = ${characters.id}
), '{}')`;

/**
 * 대표 이미지(캐릭터 얼굴): images 배열에서 비공개(hidden) 에셋을 건너뛴 첫 번째 이미지.
 * 비공개 에셋은 대화 중에만 해금되므로 목록·카드에 쓰지 않는다. 대화 목록·최근 대화처럼 캐릭터를 가리키는 자리에 쓴다.
 */
export const faceImageUrl = sql<string | null>`(
  select img->>'url' from jsonb_array_elements(${characters.images}) with ordinality as cover(img, pos)
  where (img->>'hidden') is distinct from 'true'
  order by pos limit 1
)`;

/** faceImageUrl과 같은 그림의 얼굴 위치(lib/face-frame.ts). 읽은 쪽에서 parseFace로 정리한다. */
export const faceImageFrame = sql<unknown>`(
  select img->'face' from jsonb_array_elements(${characters.images}) with ordinality as cover(img, pos)
  where (img->>'hidden') is distinct from 'true'
  order by pos limit 1
)`;

/**
 * 목록 표지: 제작자가 넣은 표지(썸네일)가 있으면 그 그림, 없으면 대표 이미지. 홈·검색·랭킹 카드처럼 작품을 고르는 자리에 쓴다.
 * 표지는 캐릭터가 아닌 그림(제목·장면)일 수 있어 대화방 얼굴로는 쓰지 않는다(faceImageUrl).
 */
export const coverImageUrl = sql<string | null>`case
  when ${characters.coverImage} <> '' and not (${characters.images} @> jsonb_build_array(jsonb_build_object('url', ${characters.coverImage}, 'hidden', true)))
  then ${characters.coverImage} else ${faceImageUrl} end`;

/** 기존 작품의 공개 소개도 편집기가 합치는 순서로 읽는다. 요약은 조회·검색에 쓰지 않는다. */
export const publicDescription = sql<string>`concat_ws(chr(10) || chr(10),
  nullif(trim(${characters.description}), ''), nullif(trim(${characters.details}->>'info'), ''))`;

/** 카드 데이터 select 컬럼 (characters ⨝ user) */
export const cardColumns = {
  id: characters.id,
  name: characters.name,
  description: sql<string>`left(${publicDescription}, 320)`,
  tagline: characters.tagline,
  imageUrl: coverImageUrl,
  chatCount: characters.chatCount,
  likeCount: publicLikeCount,
  isAdult: characters.isAdult,
  isOfficial: characters.isOfficial,
  isExclusive: characters.isExclusive,
  pairing: characters.pairing,
  publishedAt: characters.publishedAt,
  creatorId: characters.creatorId,
  creatorName: user.name,
  tags: tagNames,
};

// ── 노출 조건 ───────────────────────────────────────────────────────────

/** viewer가 차단한 제작자·캐릭터·태그가 붙은 캐릭터를 제외한다 */
export function notBlockedWhere(viewer: CurrentUser | null): SQL[] {
  if (!viewer) return [];
  return [
    notBlockedWork(viewer.id),
    sql`not exists (
      select 1 from ${characterTags}
      join ${tags} on ${tags.id} = ${characterTags.tagId}
      join ${contentBlocks} on ${contentBlocks.value} = ${tags.name}
      where ${characterTags.characterId} = ${characters.id}
        and ${contentBlocks.userId} = ${viewer.id} and ${contentBlocks.kind} = 'tag'
    )`,
  ];
}

/** 관리자 편성과 독자용 공개 목록에 공통으로 적용하는 작품 상태. */
export function publicListingWhere(): SQL {
  return and(
    eq(characters.status, "published"),
    eq(characters.visibility, "public"),
    eq(characters.reviewStatus, "approved"),
    eq(characters.moderation, "ok"),
  )!;
}

/** 홈·랭킹·검색 등 공개 목록에서는 독자의 차단과 연령 필터도 적용한다. */
export function listableWhere(viewer: CurrentUser | null): SQL {
  const conditions = [publicListingWhere(), ...notBlockedWhere(viewer)];
  if (!canSeeAdult(viewer)) conditions.push(eq(characters.isAdult, false));
  return and(...conditions)!;
}

/**
 * 내가 직접 고른 목록(관심 캐릭터·최근 대화)에 보여 줄 수 있는 조건.
 * 링크 공개·운영자 숨김 캐릭터도 포함하지만, 삭제·비공개·위반·심사 전·성인 필터는 지킨다.
 */
export function accessibleWhere(viewer: CurrentUser | null): SQL {
  const conditions: SQL[] = [
    eq(characters.status, "published"),
    inArray(characters.visibility, ["public", "link"]),
    eq(characters.reviewStatus, "approved"),
    ne(characters.moderation, "violated"),
    ...notBlockedWhere(viewer),
  ];
  if (!canSeeAdult(viewer)) conditions.push(eq(characters.isAdult, false));
  return and(...conditions)!;
}

/** 관계 장르 필터(bl·hl·gl). BL·HL 모두 즐기는 캐릭터는 BL·HL 양쪽에 보인다 */
export function pairingWhere(filter?: string): SQL | undefined {
  const values = pairingsFor(filter);
  return values ? inArray(characters.pairing, values) : undefined;
}

/** 홈·추천·랜덤의 관계 장르 선호: 다른 커플링이 분명한 작품만 뺀다 (lib/pairing.ts pairingPreferenceOf) */
export function pairingPreferenceWhere(filter?: string): SQL | undefined {
  const pref = pairingPreferenceOf(filter);
  return pref ? notInArray(characters.pairing, pref.excluded) : undefined;
}

/** 고른 관계 장르 작품을 앞에 세우는 정렬 키. 선호가 없으면 빈 배열 */
export function pairingPreferenceOrder(filter?: string): SQL[] {
  const pref = pairingPreferenceOf(filter);
  return pref ? [sql`(case when ${inArray(characters.pairing, pref.preferred)} then 0 else 1 end)`] : [];
}

function escapeLike(value: string) {
  return value.replaceAll(/[%_\\]/g, (m) => `\\${m}`);
}

/** 태그 이름이 정확히 일치하는 캐릭터 ID 서브쿼리 */
function hasTag(name: string) {
  return inArray(
    characters.id,
    db
      .select({ id: characterTags.characterId })
      .from(characterTags)
      .innerJoin(tags, eq(tags.id, characterTags.tagId))
      .where(eq(tags.name, name)),
  );
}

/** 관계 장르를 추측하지 않는다. 로맨스·로판 카테고리나 그 이름의 공개 태그만 쓴다. */
export function romanceWhere(): SQL {
  return or(
    inArray(characters.categoryId, ["romance", "rofan"]),
    inArray(
      characters.id,
      db.select({ id: characterTags.characterId }).from(characterTags)
        .innerJoin(tags, eq(tags.id, characterTags.tagId))
        .where(inArray(tags.name, ["로맨스", "로판", "로맨스판타지"])),
    ),
  )!;
}

function collectionWhere(opts: Collection) {
  return and(
    pairingWhere(opts.pairing),
    opts.unpairedOnly ? eq(characters.pairing, "none") : undefined,
    opts.romanceOnly ? romanceWhere() : undefined,
    opts.exclusiveOnly ? eq(characters.isExclusive, true) : undefined,
    opts.generalOnly ? eq(characters.isAdult, false) : undefined,
  );
}

/** 실제로 이 화면에서 볼 수 있는 작품의 소재만 제안한다. 태그 없는 작품도 목록에는 남는다. */
export async function collectionTopics(viewer: CurrentUser | null, collection: Collection) {
  await connection();
  const rows = await db.select({ name: tags.name }).from(characterTags)
    .innerJoin(tags, eq(tags.id, characterTags.tagId))
    .innerJoin(characters, eq(characters.id, characterTags.characterId))
    .where(and(
      listableWhere(viewer),
      collectionWhere(collection),
      sql`lower(${tags.name}) not in ('bl', 'hl', 'gl')`,
      sql`length(${tags.name}) between 1 and 30`,
    ))
    .groupBy(tags.name)
    .orderBy(desc(sql`count(*)`), tags.name)
    .limit(10);
  return rows.map((r) => r.name);
}

// ── 목록 ────────────────────────────────────────────────────────────────

export type CharacterSort = "popular" | "new" | "likes" | "relevance";

export type ListOptions = Collection & {
  viewer: CurrentUser | null;
  sort?: CharacterSort;
  /**
   * 관계 장르 선호 all | bl | hl | gl (홈·추천: 다른 커플링 작품만 빼고 고른 장르를 앞에 세운다).
   * 최신순(new)은 '방금 올라온' 순서를 지키려고 앞에 세우지 않는다.
   */
  preferPairing?: string;
  tag?: string;
  /** 모든 태그를 가진 캐릭터만 (AND) */
  tagsAll?: string[];
  categoryId?: string;
  creatorId?: string;
  officialOnly?: boolean;
  /** 신작 런칭 부스트 기간(characters.boost_until)인 캐릭터만 */
  boostedOnly?: boolean;
  contestBoostIds?: string[];
  adultOnly?: boolean;
  query?: string;
  /** 최근 N일 안에 공개된 캐릭터만 */
  publishedWithinDays?: number;
  /** 이 ID들 안에서만 */
  ids?: string[];
  excludeIds?: string[];
  limit?: number;
  offset?: number;
};

export async function listCharacters(opts: ListOptions): Promise<CharacterCardData[]> {
  await connection();
  const where: (SQL | undefined)[] = [listableWhere(opts.viewer), collectionWhere(opts), pairingPreferenceWhere(opts.preferPairing)];
  if (opts.categoryId) where.push(eq(characters.categoryId, opts.categoryId));
  if (opts.creatorId) where.push(eq(characters.creatorId, opts.creatorId));
  if (opts.officialOnly) where.push(eq(characters.isOfficial, true));
  if (opts.boostedOnly) {
    const regular = gt(characters.boostUntil, new Date());
    where.push(opts.contestBoostIds?.length ? or(regular, inArray(characters.id, opts.contestBoostIds)) : regular);
  }
  if (opts.adultOnly) where.push(eq(characters.isAdult, true));
  if (opts.publishedWithinDays) {
    where.push(gte(characters.publishedAt, new Date(Date.now() - opts.publishedWithinDays * 86_400_000)));
  }
  if (opts.tag) where.push(hasTag(opts.tag));
  for (const t of opts.tagsAll ?? []) where.push(hasTag(t));
  if (opts.ids) where.push(opts.ids.length ? inArray(characters.id, opts.ids) : sql`false`);
  if (opts.excludeIds?.length) where.push(notInArray(characters.id, opts.excludeIds));

  const q = opts.query?.trim();
  if (q) {
    const pattern = `%${escapeLike(q)}%`;
    where.push(
      or(
        ilike(characters.name, pattern),
        ilike(characters.tagline, pattern),
        ilike(publicDescription, pattern),
        inArray(
          characters.id,
          db
            .select({ id: characterTags.characterId })
            .from(characterTags)
            .innerJoin(tags, eq(tags.id, characterTags.tagId))
            .where(ilike(tags.name, pattern)),
        ),
      )!,
    );
  }

  let order: SQL[];
  if (opts.sort === "new") order = [desc(characters.publishedAt)];
  else if (opts.sort === "likes") order = [desc(publicLikeCount), desc(characters.chatCount)];
  else if (opts.sort === "relevance" && q) {
    // 정확도: 이름 완전 일치 > 이름 앞부분 일치 > 이름 포함 > 태그 일치 > 소개 포함
    const prefix = `${escapeLike(q)}%`;
    const contains = `%${escapeLike(q)}%`;
    order = [
      sql`case
        when lower(${characters.name}) = lower(${q}) then 0
        when ${characters.name} ilike ${prefix} then 1
        when ${characters.name} ilike ${contains} then 2
        when exists (
          select 1 from ${characterTags} join ${tags} on ${tags.id} = ${characterTags.tagId}
          where ${characterTags.characterId} = ${characters.id} and lower(${tags.name}) = lower(${q})
        ) then 3
        else 4
      end`,
      desc(characters.chatCount),
    ];
  } else order = [desc(characters.chatCount), desc(characters.publishedAt)];
  if (opts.sort !== "new") order = [...pairingPreferenceOrder(opts.preferPairing), ...order];

  return db
    .select(cardColumns)
    .from(characters)
    .innerJoin(user, eq(user.id, characters.creatorId))
    .where(and(...where))
    .orderBy(...order)
    .limit(opts.limit ?? 20)
    .offset(opts.offset ?? 0);
}

/** 관심(좋아요) 캐릭터: 최근에 찜한 순 */
export async function listLikedCharacters(viewer: CurrentUser, limit = 60): Promise<CharacterCardData[]> {
  await connection();
  return db
    .select(cardColumns)
    .from(likes)
    .innerJoin(characters, eq(characters.id, likes.characterId))
    .innerJoin(user, eq(user.id, characters.creatorId))
    .where(and(eq(likes.userId, viewer.id), accessibleWhere(viewer)))
    .orderBy(desc(likes.createdAt))
    .limit(limit);
}

/** 팔로잉 제작자의 공개작: 최신 공개순 */
export async function listFollowingCharacters(
  viewer: CurrentUser,
  opts: { limit?: number; withinDays?: number } = {},
): Promise<CharacterCardData[]> {
  await connection();
  const where: SQL[] = [
    listableWhere(viewer),
    inArray(
      characters.creatorId,
      db.select({ id: follows.followingId }).from(follows).where(eq(follows.followerId, viewer.id)),
    ),
  ];
  if (opts.withinDays) where.push(gte(characters.publishedAt, new Date(Date.now() - opts.withinDays * 86_400_000)));
  return db
    .select(cardColumns)
    .from(characters)
    .innerJoin(user, eq(user.id, characters.creatorId))
    .where(and(...where))
    .orderBy(desc(characters.publishedAt))
    .limit(opts.limit ?? 60);
}

/** viewer가 팔로우하는 제작자 수 */
export async function followingCount(viewerId: string) {
  await connection();
  const [row] = await db.select({ value: sql<number>`count(*)::int` }).from(follows).where(eq(follows.followerId, viewerId));
  return row?.value ?? 0;
}

// ── 랭킹 ────────────────────────────────────────────────────────────────

export type RankingSort = "chats" | "likes" | "new";

/**
 * 기간 랭킹.
 * - chats: 기간 안에 사용자가 보낸 메시지 수 (제작자 본인과 관리자 제외)
 * - likes: 기간 안에 받은 좋아요 수 (관리자 제외, 제작자 본인 포함)
 * - new: 최근 공개순
 * hours가 null이고 since도 없으면 누적 값으로 정렬한다. 대화량순은 기록이 같으면 누적 대화 수, 최근 공개순이다.
 */
export async function rankCharacters(opts: {
  viewer: CurrentUser | null;
  hours: number | null;
  /** hours 대신 이 시각부터 집계한다 (오늘의 남주: 한국 시간 0시부터) */
  since?: Date;
  sort?: RankingSort;
  newOnly?: boolean;
  /** 공개한 지 N시간이 지나지 않은 캐릭터만 (급상승 신작·오늘 신작) */
  publishedWithinHours?: number;
  /** 남성 캐릭터만 (maleLeadWhere) */
  maleLead?: boolean;
  tag?: string;
  /** 관계 장르 필터 (탐색 탭·필터 칩: 그 장르만) */
  pairing?: string;
  /** 관계 장르 선호 (홈: 다른 커플링 작품만 뺀다. 순위라서 앞에 세우지는 않는다) */
  preferPairing?: string;
  limit?: number;
}): Promise<(CharacterCardData & { score: number })[]> {
  await connection();
  const where: (SQL | undefined)[] = [listableWhere(opts.viewer), pairingWhere(opts.pairing), pairingPreferenceWhere(opts.preferPairing)];
  if (opts.tag) where.push(hasTag(opts.tag));
  if (opts.newOnly) where.push(gte(characters.publishedAt, new Date(Date.now() - NEW_CHARACTER_DAYS * 86_400_000)));
  if (opts.publishedWithinHours) {
    where.push(gte(characters.publishedAt, new Date(Date.now() - opts.publishedWithinHours * 3_600_000)));
  }
  if (opts.maleLead) where.push(maleLeadWhere());

  const sort = opts.sort ?? "chats";

  // 기간 집계는 캐릭터마다 상관 서브쿼리를 돌리지 않고, 한 번 group by 한 결과를 붙인다.
  const sinceDate = opts.since ?? (opts.hours ? new Date(Date.now() - opts.hours * 3_600_000) : null);
  const counted = alias(characters, "counted_character");
  const counter = alias(user, "counter");
  const periodLikes = sinceDate
    ? db
        .select({ characterId: likes.characterId, n: sql<number>`count(*)::int`.as("n") })
        .from(likes)
        .innerJoin(counter, eq(counter.id, likes.userId))
        .where(and(gte(likes.createdAt, sinceDate), ne(counter.role, "admin")))
        .groupBy(likes.characterId)
        .as("period_likes")
    : null;
  const periodChats = sinceDate
    ? db
        .select({ characterId: chatRooms.characterId, n: sql<number>`count(*)::int`.as("n") })
        .from(messages)
        .innerJoin(chatRooms, eq(chatRooms.id, messages.roomId))
        .innerJoin(counted, eq(counted.id, chatRooms.characterId))
        .innerJoin(counter, eq(counter.id, chatRooms.userId))
        .where(
          and(
            eq(messages.role, "user"),
            gte(messages.createdAt, sinceDate),
            // 분기로 복사된 지난 메시지(원래 시각 유지)는 새 방이 만들어지기 전 시각이라 빼고 센다.
            sql`${messages.createdAt} >= ${chatRooms.createdAt}`,
            ne(chatRooms.userId, counted.creatorId),
            ne(counter.role, "admin"),
          ),
        )
        .groupBy(chatRooms.characterId)
        .as("period_chats")
    : null;

  let score: SQL<number>;
  let order: SQL[];
  if (sort === "likes") {
    score = periodLikes ? sql<number>`coalesce(${periodLikes.n}, 0)` : publicLikeCount;
    order = [desc(score), desc(publicLikeCount), desc(characters.chatCount)];
  } else if (sort === "new") {
    score = sql<number>`${characters.chatCount}`;
    order = [desc(characters.publishedAt)];
  } else {
    score = periodChats ? sql<number>`coalesce(${periodChats.n}, 0)` : sql<number>`${characters.chatCount}`;
    order = [desc(score), desc(characters.chatCount), desc(characters.publishedAt)];
  }

  const base = db.select({ ...cardColumns, score }).from(characters).innerJoin(user, eq(user.id, characters.creatorId));
  const joined =
    sort === "likes" && periodLikes
      ? base.leftJoin(periodLikes, eq(periodLikes.characterId, characters.id))
      : sort === "chats" && periodChats
        ? base.leftJoin(periodChats, eq(periodChats.characterId, characters.id))
        : base;
  return joined
    .where(and(...where))
    .orderBy(...order)
    .limit(opts.limit ?? 50);
}

/** 노출 가능한 캐릭터 중 무작위 1개. 관계 장르 선호가 있으면 다른 커플링 작품만 뺀다 */
export async function randomCharacterId(viewer: CurrentUser | null, preferPairing?: string) {
  await connection();
  const [row] = await db
    .select({ id: characters.id })
    .from(characters)
    .where(and(listableWhere(viewer), pairingPreferenceWhere(preferPairing)))
    .orderBy(sql`random()`)
    .limit(1);
  return row?.id ?? null;
}

// ── 제작자 검색 ─────────────────────────────────────────────────────

export type CreatorSearchResult = {
  id: string;
  name: string;
  image: string | null;
  characterCount: number;
  followerCount: number;
};

/** 닉네임으로 제작자 검색. 노출 가능한 공개작이 있는 제작자만 */
export async function searchCreators(query: string, viewer: CurrentUser | null, limit = 12): Promise<CreatorSearchResult[]> {
  await connection();
  const q = query.trim();
  if (!q) return [];
  const prefix = `${escapeLike(q)}%`;
  const contains = `%${escapeLike(q)}%`;
  const followerCountSql = sql<number>`(select count(*)::int from ${follows} where ${follows.followingId} = ${user.id})`;
  return db
    .select({
      id: user.id,
      name: user.name,
      image: user.image,
      characterCount: sql<number>`count(${characters.id})::int`,
      followerCount: followerCountSql,
    })
    .from(user)
    .innerJoin(characters, and(eq(characters.creatorId, user.id), listableWhere(viewer)))
    .where(ilike(user.name, contains))
    .groupBy(user.id)
    .orderBy(
      sql`case when lower(${user.name}) = lower(${q}) then 0 when ${user.name} ilike ${prefix} then 1 else 2 end`,
      desc(followerCountSql),
      desc(sql`sum(${characters.chatCount})`),
    )
    .limit(limit);
}

// ── 상세·접근 권한 ──────────────────────────────────────────────────────

export async function getCharacter(id: string) {
  await connection();
  if (!/^[0-9a-f-]{36}$/i.test(id)) return null;
  const [row] = await db
    .select({
      character: characters,
      likeCount: publicLikeCount,
      creator: { id: user.id, name: user.name, image: user.image },
      category: { id: categories.id, name: categories.name },
    })
    .from(characters)
    .innerJoin(user, eq(user.id, characters.creatorId))
    .leftJoin(categories, eq(categories.id, characters.categoryId))
    .where(eq(characters.id, id));
  if (!row) return null;
  const tagRows = await db
    .select({ name: tags.name })
    .from(characterTags)
    .innerJoin(tags, eq(tags.id, characterTags.tagId))
    .where(eq(characterTags.characterId, id))
    .orderBy(characterTags.sortOrder);
  return { ...row.character, likeCount: row.likeCount, creator: row.creator, category: row.category?.id ? row.category : null, tags: tagRows.map((t) => t.name) };
}

export type CharacterWithMeta = NonNullable<Awaited<ReturnType<typeof getCharacter>>>;

/**
 * 캐릭터 접근 판단 결과.
 * - ok: 볼 수 있음
 * - deleted: 삭제됨 (소유자·관리자 포함 누구도 프로필을 볼 수 없다. 기존 대화방 처리는 채팅 화면이 정한다)
 * - violated: 정책 위반으로 이용 중지 (관리자만 볼 수 있다)
 * - private: 비공개·임시 저장·심사 반려·제작자 탈퇴 대기(withdrawn)
 * - reviewing: 등록 심사 중
 * - adult_login: 성인 캐릭터, 비로그인
 * - adult_verify: 성인 캐릭터, 성인 인증 전
 * - adult_toggle: 성인 캐릭터, 성인작 탐색 꺼짐
 * - adult_closed: 성인 캐릭터, 사이트가 성인 콘텐츠를 숨기는 중 (성인 인증·로그인 안내 없이 볼 수 없다고만 알린다)
 */
export type CharacterAccess =
  | "ok"
  | "deleted"
  | "violated"
  | "private"
  | "reviewing"
  | "adult_login"
  | "adult_verify"
  | "adult_toggle"
  | "adult_closed";

type AccessTarget = Pick<Character, "status" | "visibility" | "moderation" | "reviewStatus" | "isAdult" | "creatorId">;

/**
 * 캐릭터를 볼 수 있는지와 그 근거. 소유자는 자기 캐릭터의 비공개·심사 상태와 관계없이 볼 수 있고,
 * 운영자 숨김(hidden)은 목록에서만 빠질 뿐 링크로는 열린다. 차단 여부는 DB 조회가 필요해 여기서 보지 않는다.
 * adultVisible은 사이트 설정 '성인 콘텐츠 노출'이다. 로그인했으면 viewer 값을 쓰고, 비로그인으로 이유를 보여 줄 때만 넘긴다.
 */
export function characterAccess(
  c: AccessTarget,
  viewer: CurrentUser | null,
  adultVisible = viewer?.adultContentVisible ?? true,
): CharacterAccess {
  if (c.status === "deleted") return "deleted";
  if (viewer?.role === "admin") return "ok";
  if (c.moderation === "violated") return "violated";
  if (viewer?.id === c.creatorId) return "ok";
  if (c.status !== "published" || c.visibility === "private") return "private";
  if (c.reviewStatus === "pending") return "reviewing";
  if (c.reviewStatus !== "approved") return "private";
  if (c.isAdult && !canSeeAdult(viewer)) {
    if (!adultVisible) return "adult_closed";
    if (!viewer) return "adult_login";
    if (!viewer.adultVerified) return "adult_verify";
    return "adult_toggle";
  }
  return "ok";
}

/** 캐릭터를 볼(대화할) 수 있는지. 근거가 필요하면 characterAccess를 쓴다 */
export function canViewCharacter(c: AccessTarget, viewer: CurrentUser | null) {
  return characterAccess(c, viewer) === "ok";
}

export async function hasLiked(userId: string, characterId: string) {
  await connection();
  const [row] = await db
    .select({ userId: likes.userId })
    .from(likes)
    .where(and(eq(likes.userId, userId), eq(likes.characterId, characterId)));
  return Boolean(row);
}

// ── 태그·카테고리 ───────────────────────────────────────────────────────

/** 노출 가능한 캐릭터에 많이 쓰인 태그 (viewer가 차단한 태그는 집계에서 빠진다) */
export async function popularTags(limit = 40, viewer: CurrentUser | null = null, opts: { adultOnly?: boolean } = {}) {
  await connection();
  return popularTagQuery(limit, viewer, opts.adultOnly);
}

function popularTagQuery(limit: number, viewer: CurrentUser | null, adultOnly = false) {
  const where: SQL[] = [listableWhere(viewer)];
  if (adultOnly) where.push(eq(characters.isAdult, true));
  return db
    .select({ name: tags.name, count: sql<number>`count(*)::int`.as("uses") })
    .from(characterTags)
    .innerJoin(tags, eq(tags.id, characterTags.tagId))
    .innerJoin(characters, eq(characters.id, characterTags.characterId))
    .where(and(...where))
    .groupBy(tags.name)
    .orderBy(desc(sql`count(*)`), tags.name)
    .limit(limit);
}

/** 대표 태그와 인기 상위 목록은 서로 겹칠 수 있다. 제한과 정렬을 각각 유지하면서 한 번만 조회한다. */
export async function explorerTags(viewer: CurrentUser | null) {
  await connection();
  const where: SQL[] = [eq(tags.isPrimary, true)];
  if (viewer) {
    where.push(
      sql`not exists (
        select 1 from ${contentBlocks}
        where ${contentBlocks.userId} = ${viewer.id} and ${contentBlocks.kind} = 'tag' and ${contentBlocks.value} = ${tags.name}
      )`,
    );
  }
  const ranked = popularTagQuery(80, viewer).as("ranked");
  const rows = await db
    .select({
      name: tags.name,
      priority: sql<number | null>`${tags.sortOrder}`.as("priority"),
      count: sql<number | null>`null::int`.as("uses"),
    })
    .from(tags)
    .where(and(...where))
    .unionAll(db.select({
      name: ranked.name,
      priority: sql<number | null>`null::int`,
      count: ranked.count,
    }).from(ranked))
    .orderBy(sql`priority asc nulls last, uses desc, name asc`);

  const primary: { name: string }[] = [];
  const popular: { name: string; count: number }[] = [];
  for (const { name, count } of rows) {
    if (count === null) primary.push({ name });
    else popular.push({ name, count });
  }
  return { primary, popular };
}

export async function listCategories() {
  await connection();
  return db.select().from(categories).orderBy(categories.sortOrder);
}

export async function categoryStats(viewer: CurrentUser | null = null) {
  await connection();
  return db
    .select({
      id: categories.id,
      name: categories.name,
      count: sql<number>`count(${characters.id})::int`,
      cover: sql<string | null>`(array_agg(${coverImageUrl} order by ${characters.chatCount} desc) filter (where ${coverImageUrl} is not null))[1]`,
    })
    .from(categories)
    .leftJoin(characters, and(eq(characters.categoryId, categories.id), listableWhere(viewer)))
    .groupBy(categories.id, categories.name, categories.sortOrder)
    .orderBy(categories.sortOrder);
}

// ── 프로필 부가 정보 ────────────────────────────────────────────────────

export async function isFollowing(followerId: string, followingId: string) {
  await connection();
  const [row] = await db
    .select({ id: follows.followerId })
    .from(follows)
    .where(and(eq(follows.followerId, followerId), eq(follows.followingId, followingId)));
  return Boolean(row);
}

export async function followerCount(userId: string) {
  await connection();
  const [row] = await db.select({ value: sql<number>`count(*)::int` }).from(follows).where(eq(follows.followingId, userId));
  return row?.value ?? 0;
}
