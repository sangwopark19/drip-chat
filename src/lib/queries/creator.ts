import "server-only";
import { and, asc, count, countDistinct, desc, eq, inArray, sql } from "drizzle-orm";
import { connection } from "next/server";
import { db } from "@/db";
import {
  characters,
  creatorEarnings,
  donations,
  follows,
  payoutRequests,
  postCommentLikes,
  postComments,
  postLikes,
  posts,
  starTransactions,
  user,
} from "@/db/schema";
import type { BadgeView, GradeView } from "@/components/badges/user-badge";
import { blockedUserIds } from "@/lib/moderation";
import { kstDay, shiftDay } from "@/lib/points";
import { coverImageUrl, listCharacters } from "@/lib/queries/characters";
import { badgeView, gradeView, userBlockState } from "@/lib/queries/social";
import { canSeeAdult, type CurrentUser } from "@/lib/session";

const kstStart = (day: string) => new Date(`${day}T00:00:00+09:00`);

// ── 크리에이터 프로필 ──────────────────────────────────────────────────

export type CreatorProfileData = {
  id: string;
  name: string;
  image: string | null;
  bio: string;
  badge: BadgeView | null;
  grade: GradeView | null;
  followers: number;
  following: number;
  characters: number;
  totalChats: number;
};

export async function getCreatorProfile(id: string, viewer: CurrentUser | null) {
  await connection();
  if (!id || id.length > 64) return null;
  const [creator] = await db
    .select({
      id: user.id,
      name: user.name,
      image: user.image,
      bio: user.bio,
      creatorGrade: user.creatorGrade,
      representativeBadge: user.representativeBadge,
    })
    .from(user)
    .where(eq(user.id, id));
  if (!creator) return null;

  const isSelf = viewer?.id === id;
  const publicCharacters = and(
    eq(characters.creatorId, id),
    eq(characters.status, "published"),
    eq(characters.visibility, "public"),
    eq(characters.reviewStatus, "approved"),
    eq(characters.moderation, "ok"),
  );
  const [[followers], [following], [stats], viewerFollow, blocks] = await Promise.all([
    db.select({ value: count() }).from(follows).where(eq(follows.followingId, id)),
    db.select({ value: count() }).from(follows).where(eq(follows.followerId, id)),
    db
      .select({ characters: count(), totalChats: sql<number>`coalesce(sum(${characters.chatCount}), 0)::int` })
      .from(characters)
      .where(publicCharacters),
    viewer && !isSelf
      ? db
          .select({ id: follows.followerId })
          .from(follows)
          .where(and(eq(follows.followerId, viewer.id), eq(follows.followingId, id)))
      : Promise.resolve([]),
    viewer && !isSelf ? userBlockState(viewer.id, id) : Promise.resolve({ blockedByMe: false, blockedMe: false }),
  ]);

  const profile: CreatorProfileData = {
    id: creator.id,
    name: creator.name,
    image: creator.image,
    bio: creator.bio,
    badge: badgeView(creator.representativeBadge),
    grade: gradeView(creator.creatorGrade),
    followers: followers?.value ?? 0,
    following: following?.value ?? 0,
    characters: stats?.characters ?? 0,
    totalChats: Number(stats?.totalChats ?? 0),
  };
  return {
    profile,
    relation: {
      isSelf,
      loggedIn: Boolean(viewer),
      following: viewerFollow.length > 0,
      blockedByMe: blocks.blockedByMe,
      blockedMe: blocks.blockedMe,
    },
  };
}

// ── 게시글 ─────────────────────────────────────────────────────────────

export type PostView = {
  id: string;
  authorId: string;
  content: string;
  images: string[];
  isAdult: boolean;
  pinned: boolean;
  likeCount: number;
  commentCount: number;
  liked: boolean;
  createdAt: Date;
  edited: boolean;
  /** 가린 이유. 가린 게시글은 본문·이미지를 보내지 않는다 */
  hidden: "moderation" | "adult" | null;
};

export async function listCreatorPosts(authorId: string, viewer: CurrentUser | null, limit = 50): Promise<PostView[]> {
  await connection();
  const rows = await db
    .select()
    .from(posts)
    .where(eq(posts.authorId, authorId))
    .orderBy(desc(posts.pinned), desc(posts.createdAt))
    .limit(limit);
  if (!rows.length) return [];
  const liked = viewer
    ? new Set(
        (
          await db
            .select({ id: postLikes.postId })
            .from(postLikes)
            .where(
              and(
                eq(postLikes.userId, viewer.id),
                inArray(
                  postLikes.postId,
                  rows.map((r) => r.id),
                ),
              ),
            )
        ).map((r) => r.id),
      )
    : new Set<string>();
  const isAuthor = viewer?.id === authorId;
  const adultOk = isAuthor || canSeeAdult(viewer);

  return rows.map((p) => {
    const hidden = p.moderation === "hidden" ? "moderation" : p.isAdult && !adultOk ? "adult" : null;
    return {
      id: p.id,
      authorId: p.authorId,
      content: hidden ? "" : p.content,
      images: hidden ? [] : p.images,
      isAdult: p.isAdult,
      pinned: p.pinned,
      likeCount: p.likeCount,
      commentCount: p.commentCount,
      liked: liked.has(p.id),
      createdAt: p.createdAt,
      edited: p.updatedAt.getTime() - p.createdAt.getTime() > 60_000,
      hidden,
    };
  });
}

export async function countCreatorPosts(authorId: string) {
  await connection();
  const [row] = await db.select({ value: count() }).from(posts).where(eq(posts.authorId, authorId));
  return row?.value ?? 0;
}

export type PostCommentSort = "likes" | "new";

export type PostCommentView = {
  id: string;
  content: string;
  createdAt: Date;
  likeCount: number;
  liked: boolean;
  isAuthor: boolean;
  blocked: boolean;
  user: { id: string; name: string; image: string | null; badge: BadgeView | null };
};

export async function listPostComments(opts: {
  postId: string;
  postAuthorId: string;
  viewer: CurrentUser | null;
  sort: PostCommentSort;
  limit?: number;
}): Promise<PostCommentView[]> {
  await connection();
  const rows = await db
    .select({
      id: postComments.id,
      content: postComments.content,
      createdAt: postComments.createdAt,
      likeCount: postComments.likeCount,
      userId: user.id,
      userName: user.name,
      userImage: user.image,
      userBadge: user.representativeBadge,
    })
    .from(postComments)
    .innerJoin(user, eq(user.id, postComments.userId))
    .where(eq(postComments.postId, opts.postId))
    .orderBy(
      ...(opts.sort === "likes"
        ? [desc(postComments.likeCount), asc(postComments.createdAt)]
        : [desc(postComments.createdAt)]),
    )
    .limit(opts.limit ?? 100);
  if (!rows.length) return [];
  const [likedRows, blocked] = await Promise.all([
    opts.viewer
      ? db
          .select({ id: postCommentLikes.commentId })
          .from(postCommentLikes)
          .where(
            and(
              eq(postCommentLikes.userId, opts.viewer.id),
              inArray(
                postCommentLikes.commentId,
                rows.map((r) => r.id),
              ),
            ),
          )
      : Promise.resolve([]),
    opts.viewer ? blockedUserIds(opts.viewer.id) : Promise.resolve([]),
  ]);
  const likedSet = new Set(likedRows.map((r) => r.id));
  const blockedSet = new Set(blocked);
  return rows.map((r) => {
    const isBlocked = blockedSet.has(r.userId);
    return {
      id: r.id,
      content: isBlocked ? "" : r.content,
      createdAt: r.createdAt,
      likeCount: r.likeCount,
      liked: likedSet.has(r.id),
      isAuthor: r.userId === opts.postAuthorId,
      blocked: isBlocked,
      user: {
        id: r.userId,
        name: isBlocked ? "차단한 사용자" : r.userName,
        image: isBlocked ? null : r.userImage,
        badge: isBlocked ? null : badgeView(r.userBadge),
      },
    };
  });
}

// ── 크리에이터 클럽 ────────────────────────────────────────────────────

export async function listOfficialCreators(viewer: CurrentUser | null, limit = 30) {
  await connection();
  const blocked = viewer ? new Set(await blockedUserIds(viewer.id)) : new Set<string>();
  const rows = await db
    .select({
      id: user.id,
      name: user.name,
      image: user.image,
      bio: user.bio,
      representativeBadge: user.representativeBadge,
      // 단일 테이블 쿼리에서는 drizzle이 컬럼에 테이블명을 붙이지 않으므로 바깥 행을 직접 가리킨다.
      followers: sql<number>`(select count(*)::int from ${follows} f where f.following_id = "user"."id")`,
    })
    .from(user)
    .where(eq(user.creatorGrade, "official"))
    .orderBy(desc(sql`(select count(*) from ${follows} f where f.following_id = "user"."id")`))
    .limit(limit);
  const visible = rows.filter((r) => !blocked.has(r.id));
  const works = await Promise.all(
    visible.map((r) => listCharacters({ viewer, creatorId: r.id, sort: "popular", limit: 3 })),
  );
  return visible.map((r, i) => ({
    id: r.id,
    name: r.name,
    image: r.image,
    bio: r.bio,
    badge: badgeView(r.representativeBadge),
    followers: r.followers,
    characters: works[i] ?? [],
  }));
}

// ── 수익 (스타) ────────────────────────────────────────────────────────

export async function getEarningsSummary(userId: string) {
  await connection();
  const today = kstDay();
  const yesterday = shiftDay(today, -1);
  const monthStart = `${today.slice(0, 7)}-01`;

  const [[bal], [chat], [don]] = await Promise.all([
    db.select({ stars: user.stars, grade: user.creatorGrade }).from(user).where(eq(user.id, userId)),
    db
      .select({
        yesterday: sql<number>`coalesce(sum(${creatorEarnings.stars}) filter (where ${creatorEarnings.day} = ${yesterday}), 0)::int`,
        month: sql<number>`coalesce(sum(${creatorEarnings.stars}) filter (where ${creatorEarnings.day} >= ${monthStart}), 0)::int`,
        total: sql<number>`coalesce(sum(${creatorEarnings.stars}), 0)::int`,
      })
      .from(creatorEarnings)
      .where(eq(creatorEarnings.creatorId, userId)),
    db
      .select({
        yesterday: sql<number>`coalesce(sum(${donations.stars}) filter (where ${donations.createdAt} >= ${kstStart(yesterday).toISOString()} and ${donations.createdAt} < ${kstStart(today).toISOString()}), 0)::int`,
        month: sql<number>`coalesce(sum(${donations.stars}) filter (where ${donations.createdAt} >= ${kstStart(monthStart).toISOString()}), 0)::int`,
        total: sql<number>`coalesce(sum(${donations.stars}), 0)::int`,
      })
      .from(donations)
      .where(eq(donations.toUserId, userId)),
  ]);
  return {
    stars: bal?.stars ?? 0,
    grade: bal?.grade ?? "none",
    yesterday: (chat?.yesterday ?? 0) + (don?.yesterday ?? 0),
    month: (chat?.month ?? 0) + (don?.month ?? 0),
    total: (chat?.total ?? 0) + (don?.total ?? 0),
  };
}

export type CharacterEarning = {
  characterId: string;
  name: string;
  imageUrl: string | null;
  isExclusive: boolean;
  total: number;
  yesterday: number;
  chats: number;
  lastDay: string;
};

export async function listCharacterEarnings(userId: string): Promise<CharacterEarning[]> {
  await connection();
  const yesterday = shiftDay(kstDay(), -1);
  return db
    .select({
      characterId: characters.id,
      name: characters.name,
      imageUrl: coverImageUrl,
      isExclusive: characters.isExclusive,
      total: sql<number>`coalesce(sum(${creatorEarnings.stars}), 0)::int`,
      yesterday: sql<number>`coalesce(sum(${creatorEarnings.stars}) filter (where ${creatorEarnings.day} = ${yesterday}), 0)::int`,
      chats: sql<number>`coalesce(sum(${creatorEarnings.chats}), 0)::int`,
      lastDay: sql<string>`max(${creatorEarnings.day})`,
    })
    .from(creatorEarnings)
    .innerJoin(characters, eq(characters.id, creatorEarnings.characterId))
    .where(eq(creatorEarnings.creatorId, userId))
    .groupBy(characters.id, characters.name, characters.images, characters.isExclusive)
    .orderBy(desc(sql`sum(${creatorEarnings.stars})`))
    .limit(100);
}

export async function listStarHistory(userId: string, limit = 50) {
  await connection();
  return db
    .select({
      id: starTransactions.id,
      type: starTransactions.type,
      description: starTransactions.description,
      amount: starTransactions.amount,
      balanceAfter: starTransactions.balanceAfter,
      createdAt: starTransactions.createdAt,
    })
    .from(starTransactions)
    .where(eq(starTransactions.userId, userId))
    .orderBy(desc(starTransactions.createdAt))
    .limit(limit);
}

export async function listPayoutRequests(userId: string, limit = 20) {
  await connection();
  return db
    .select({
      id: payoutRequests.id,
      stars: payoutRequests.stars,
      status: payoutRequests.status,
      note: payoutRequests.note,
      adminNote: payoutRequests.adminNote,
      createdAt: payoutRequests.createdAt,
      processedAt: payoutRequests.processedAt,
    })
    .from(payoutRequests)
    .where(eq(payoutRequests.userId, userId))
    .orderBy(desc(payoutRequests.createdAt))
    .limit(limit);
}

// ── 후원 내역 ──────────────────────────────────────────────────────────

export type DonationItem = {
  id: string;
  amount: number;
  stars: number;
  message: string;
  createdAt: Date;
  counterpart: { id: string; name: string; image: string | null };
  character: { id: string; name: string } | null;
};

const counterpartUser = {
  id: user.id,
  name: user.name,
  image: user.image,
};

export async function listReceivedDonations(userId: string, limit = 100) {
  await connection();
  const [[totals], rows] = await Promise.all([
    db
      .select({
        count: count(),
        amount: sql<number>`coalesce(sum(${donations.amount}), 0)::int`,
        stars: sql<number>`coalesce(sum(${donations.stars}), 0)::int`,
        supporters: countDistinct(donations.fromUserId),
      })
      .from(donations)
      .where(eq(donations.toUserId, userId)),
    db
      .select({
        id: donations.id,
        amount: donations.amount,
        stars: donations.stars,
        message: donations.message,
        createdAt: donations.createdAt,
        counterpart: counterpartUser,
        characterId: characters.id,
        characterName: characters.name,
      })
      .from(donations)
      .innerJoin(user, eq(user.id, donations.fromUserId))
      .leftJoin(characters, eq(characters.id, donations.characterId))
      .where(eq(donations.toUserId, userId))
      .orderBy(desc(donations.createdAt))
      .limit(limit),
  ]);
  return {
    totals: {
      count: totals?.count ?? 0,
      amount: totals?.amount ?? 0,
      stars: totals?.stars ?? 0,
      supporters: totals?.supporters ?? 0,
    },
    items: rows.map(toDonationItem),
  };
}

export async function listSentDonations(userId: string, limit = 100) {
  await connection();
  const [[totals], rows] = await Promise.all([
    db
      .select({
        count: count(),
        amount: sql<number>`coalesce(sum(${donations.amount}), 0)::int`,
        creators: countDistinct(donations.toUserId),
        characters: countDistinct(donations.characterId),
      })
      .from(donations)
      .where(eq(donations.fromUserId, userId)),
    db
      .select({
        id: donations.id,
        amount: donations.amount,
        stars: donations.stars,
        message: donations.message,
        createdAt: donations.createdAt,
        counterpart: counterpartUser,
        characterId: characters.id,
        characterName: characters.name,
      })
      .from(donations)
      .innerJoin(user, eq(user.id, donations.toUserId))
      .leftJoin(characters, eq(characters.id, donations.characterId))
      .where(eq(donations.fromUserId, userId))
      .orderBy(desc(donations.createdAt))
      .limit(limit),
  ]);
  return {
    totals: {
      count: totals?.count ?? 0,
      amount: totals?.amount ?? 0,
      creators: totals?.creators ?? 0,
      characters: totals?.characters ?? 0,
    },
    items: rows.map(toDonationItem),
  };
}

function toDonationItem(r: {
  id: string;
  amount: number;
  stars: number;
  message: string;
  createdAt: Date;
  counterpart: { id: string; name: string; image: string | null };
  characterId: string | null;
  characterName: string | null;
}): DonationItem {
  return {
    id: r.id,
    amount: r.amount,
    stars: r.stars,
    message: r.message,
    createdAt: r.createdAt,
    counterpart: r.counterpart,
    character: r.characterId ? { id: r.characterId, name: r.characterName ?? "" } : null,
  };
}
