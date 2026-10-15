import "server-only";
import { and, desc, eq, gte, ilike, inArray, or, sql, type SQL } from "drizzle-orm";
import { connection } from "next/server";
import { db } from "@/db";
import { categories, characters, characterTags, chatRooms, comments, follows, likes, messages, tags, user } from "@/db/schema";
import { canSeeAdult, type CurrentUser } from "@/lib/session";

export type CharacterCardData = {
  id: string;
  name: string;
  description: string;
  imageUrl: string | null;
  chatCount: number;
  likeCount: number;
  isAdult: boolean;
  isOfficial: boolean;
  publishedAt: Date | null;
  creatorId: string;
  creatorName: string;
  tags: string[];
};

const tagNames = sql<string[]>`coalesce((
  select array_agg(${tags.name} order by ${characterTags.sortOrder})
  from ${characterTags} join ${tags} on ${tags.id} = ${characterTags.tagId}
  where ${characterTags.characterId} = ${characters.id}
), '{}')`;

const cardColumns = {
  id: characters.id,
  name: characters.name,
  description: characters.description,
  imageUrl: sql<string | null>`${characters.images}->0->>'url'`,
  chatCount: characters.chatCount,
  likeCount: characters.likeCount,
  isAdult: characters.isAdult,
  isOfficial: characters.isOfficial,
  publishedAt: characters.publishedAt,
  creatorId: characters.creatorId,
  creatorName: user.name,
  tags: tagNames,
};

/** 공개 목록에 노출 가능한 캐릭터 조건 (+ 성인 필터) */
export function listableWhere(viewer: CurrentUser | null): SQL {
  const conditions = [eq(characters.status, "published"), eq(characters.visibility, "public")];
  if (!canSeeAdult(viewer)) conditions.push(eq(characters.isAdult, false));
  return and(...conditions)!;
}

export type ListOptions = {
  viewer: CurrentUser | null;
  sort?: "popular" | "new" | "likes";
  gender?: string;
  tag?: string;
  categoryId?: string;
  creatorId?: string;
  officialOnly?: boolean;
  query?: string;
  /** 최근 N일 안에 공개된 캐릭터만 */
  publishedWithinDays?: number;
  limit?: number;
  offset?: number;
};

export async function listCharacters(opts: ListOptions): Promise<CharacterCardData[]> {
  await connection();
  const where: SQL[] = [listableWhere(opts.viewer)];
  if (opts.gender && opts.gender !== "all") {
    where.push(or(eq(characters.targetGender, opts.gender), eq(characters.targetGender, "all"))!);
  }
  if (opts.categoryId) where.push(eq(characters.categoryId, opts.categoryId));
  if (opts.creatorId) where.push(eq(characters.creatorId, opts.creatorId));
  if (opts.officialOnly) where.push(eq(characters.isOfficial, true));
  if (opts.publishedWithinDays) {
    where.push(gte(characters.publishedAt, new Date(Date.now() - opts.publishedWithinDays * 86_400_000)));
  }
  if (opts.tag) {
    where.push(
      inArray(
        characters.id,
        db
          .select({ id: characterTags.characterId })
          .from(characterTags)
          .innerJoin(tags, eq(tags.id, characterTags.tagId))
          .where(eq(tags.name, opts.tag)),
      ),
    );
  }
  if (opts.query?.trim()) {
    const q = `%${opts.query.trim().replaceAll(/[%_\\]/g, (m) => `\\${m}`)}%`;
    where.push(
      or(
        ilike(characters.name, q),
        ilike(characters.description, q),
        inArray(
          characters.id,
          db
            .select({ id: characterTags.characterId })
            .from(characterTags)
            .innerJoin(tags, eq(tags.id, characterTags.tagId))
            .where(ilike(tags.name, q)),
        ),
      )!,
    );
  }
  const order =
    opts.sort === "new"
      ? [desc(characters.publishedAt)]
      : opts.sort === "likes"
        ? [desc(characters.likeCount), desc(characters.chatCount)]
        : [desc(characters.chatCount), desc(characters.publishedAt)];

  return db
    .select(cardColumns)
    .from(characters)
    .innerJoin(user, eq(user.id, characters.creatorId))
    .where(and(...where))
    .orderBy(...order)
    .limit(opts.limit ?? 20)
    .offset(opts.offset ?? 0);
}

/**
 * 기간 랭킹: 해당 기간에 오간 사용자 메시지 수로 정렬한다.
 * 기간 내 대화가 없으면 누적 대화 수로 보충한다.
 */
export async function rankCharacters(opts: {
  viewer: CurrentUser | null;
  days: number | null;
  newOnly?: boolean;
  gender?: string;
  limit?: number;
}): Promise<(CharacterCardData & { periodChats: number })[]> {
  await connection();
  const where: SQL[] = [listableWhere(opts.viewer)];
  if (opts.gender && opts.gender !== "all") {
    where.push(or(eq(characters.targetGender, opts.gender), eq(characters.targetGender, "all"))!);
  }
  if (opts.newOnly) where.push(gte(characters.publishedAt, new Date(Date.now() - 30 * 86_400_000)));

  const since = opts.days ? new Date(Date.now() - opts.days * 86_400_000) : null;
  const periodChats = since
    ? sql<number>`coalesce((
        select count(*)::int from ${messages}
        join ${chatRooms} on ${chatRooms.id} = ${messages.roomId}
        where ${chatRooms.characterId} = ${characters.id}
          and ${messages.role} = 'user'
          and ${messages.createdAt} >= ${since.toISOString()}
      ), 0)`
    : sql<number>`${characters.chatCount}`;

  return db
    .select({ ...cardColumns, periodChats })
    .from(characters)
    .innerJoin(user, eq(user.id, characters.creatorId))
    .where(and(...where))
    .orderBy(desc(periodChats), desc(characters.chatCount))
    .limit(opts.limit ?? 50);
}

export async function getCharacter(id: string) {
  await connection();
  if (!/^[0-9a-f-]{36}$/i.test(id)) return null;
  const [row] = await db
    .select({
      character: characters,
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
  return { ...row.character, creator: row.creator, category: row.category?.id ? row.category : null, tags: tagRows.map((t) => t.name) };
}

export type CharacterWithMeta = NonNullable<Awaited<ReturnType<typeof getCharacter>>>;

/** 비공개·성인 캐릭터 접근 권한 */
export function canViewCharacter(c: CharacterWithMeta, viewer: CurrentUser | null) {
  const isOwner = viewer?.id === c.creatorId;
  if (isOwner || viewer?.role === "admin") return true;
  if (c.status !== "published") return false;
  if (c.visibility === "private") return false;
  if (c.isAdult && !canSeeAdult(viewer)) return false;
  return true;
}

export async function hasLiked(userId: string, characterId: string) {
  await connection();
  const [row] = await db
    .select({ userId: likes.userId })
    .from(likes)
    .where(and(eq(likes.userId, userId), eq(likes.characterId, characterId)));
  return Boolean(row);
}

export async function popularTags(limit = 40) {
  await connection();
  return db
    .select({ name: tags.name, count: sql<number>`count(*)::int` })
    .from(characterTags)
    .innerJoin(tags, eq(tags.id, characterTags.tagId))
    .innerJoin(characters, eq(characters.id, characterTags.characterId))
    .where(and(eq(characters.status, "published"), eq(characters.visibility, "public"), eq(characters.isAdult, false)))
    .groupBy(tags.name)
    .orderBy(desc(sql`count(*)`))
    .limit(limit);
}

export async function listCategories() {
  await connection();
  return db.select().from(categories).orderBy(categories.sortOrder);
}

export async function listComments(characterId: string, limit = 50) {
  await connection();
  return db
    .select({
      id: comments.id,
      content: comments.content,
      createdAt: comments.createdAt,
      userId: comments.userId,
      userName: user.name,
      userImage: user.image,
    })
    .from(comments)
    .innerJoin(user, eq(user.id, comments.userId))
    .where(eq(comments.characterId, characterId))
    .orderBy(desc(comments.createdAt))
    .limit(limit);
}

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

export async function categoryStats() {
  await connection();
  return db
    .select({
      id: categories.id,
      name: categories.name,
      count: sql<number>`count(${characters.id})::int`,
      cover: sql<string | null>`(array_agg(${characters.images}->0->>'url' order by ${characters.chatCount} desc))[1]`,
    })
    .from(categories)
    .leftJoin(
      characters,
      and(
        eq(characters.categoryId, categories.id),
        eq(characters.status, "published"),
        eq(characters.visibility, "public"),
        eq(characters.isAdult, false),
      ),
    )
    .groupBy(categories.id, categories.name, categories.sortOrder)
    .orderBy(categories.sortOrder);
}
