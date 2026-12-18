import "server-only";
import { and, asc, count, countDistinct, desc, eq, gt, gte, inArray, isNull, lt, ne, sql } from "drizzle-orm";
import { connection } from "next/server";
import { db } from "@/db";
import {
  characterDrafts,
  characters,
  creatorEarnings,
  donations,
  follows,
  payoutRequests,
  pointTransactions,
  postCommentLikes,
  postComments,
  postLikes,
  posts,
  referrals,
  starTransactions,
  user,
} from "@/db/schema";
import type { BadgeView, GradeView } from "@/components/badges/user-badge";
import { atLeast } from "@/lib/club-tiers";
import { WITHDRAWN_CREATOR_ID } from "@/lib/config";
import { chatUsageAt, chatUsageByUser } from "@/lib/creator";
import { activeCreatorIds, type FoundingStatus } from "@/lib/founding";
import { blockedUserIds } from "@/lib/moderation";
import { kstDay, shiftDay } from "@/lib/points";
import { coverImageUrl, listCharacters } from "@/lib/queries/characters";
import { badgeView, gradeView, userBlockState } from "@/lib/queries/social";
import { canSeeAdult, type CurrentUser } from "@/lib/session";
import { isAdultContentVisible } from "@/lib/settings";

const kstStart = (day: string) => new Date(`${day}T00:00:00+09:00`);

// ── 제작자 프로필 ──────────────────────────────────────────────────

export type CreatorProfileData = {
  id: string;
  name: string;
  image: string | null;
  bio: string;
  badge: BadgeView | null;
  grade: GradeView | null;
  /** 아른 클럽 남작 이상이 동의했을 때만 보이는 '서포터' 배지 (결제 등급 자체는 보이지 않는다) */
  supporter: boolean;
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
      clubTier: user.clubTier,
      supporterBadge: user.supporterBadge,
    })
    .from(user)
    // 탈퇴 대기 중인 계정과 탈퇴한 제작자 시스템 계정은 프로필을 보여 주지 않는다.
    .where(and(eq(user.id, id), isNull(user.deletionRequestedAt), ne(user.id, WITHDRAWN_CREATOR_ID)));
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
    supporter: creator.supporterBadge && atLeast(creator.clubTier, "baron"),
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
  // 사이트가 성인 콘텐츠를 숨기는 중이면 작성자가 아닌 사람에게는 성인 게시글을 '성인 게시글' 안내 없이 아예 빼고 보여 준다.
  const excludeAdult = viewer?.id !== authorId && !(await isAdultContentVisible());
  const rows = await db
    .select()
    .from(posts)
    .where(and(eq(posts.authorId, authorId), excludeAdult ? eq(posts.isAdult, false) : undefined))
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

/** excludeAdult: 성인 게시글을 빼고 센다 (사이트가 성인 콘텐츠를 숨기는 중, 작성자가 아닌 사람이 볼 때) */
export async function countCreatorPosts(authorId: string, opts: { excludeAdult?: boolean } = {}) {
  await connection();
  const [row] = await db
    .select({ value: count() })
    .from(posts)
    .where(and(eq(posts.authorId, authorId), opts.excludeAdult ? eq(posts.isAdult, false) : undefined));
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

// ── 제작자 클럽 ────────────────────────────────────────────────────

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

/**
 * 마이페이지 제작자 묶음용: 지우지 않은 내 캐릭터 수(내 캐릭터 화면 '전체'와 같은 기준)와 임시 저장 수.
 * 보일지 말지는 lib/me-menu.ts showsCreatorTools가 정한다.
 */
export async function countMyWork(userId: string) {
  await connection();
  const [[made], [drafts]] = await Promise.all([
    db
      .select({ value: count() })
      .from(characters)
      .where(and(eq(characters.creatorId, userId), ne(characters.status, "deleted"))),
    db.select({ value: count() }).from(characterDrafts).where(eq(characterDrafts.userId, userId)),
  ]);
  return { characters: made?.value ?? 0, drafts: drafts?.value ?? 0 };
}

// ── 수익 (스타) ────────────────────────────────────────────────────────

export async function getEarningsSummary(userId: string) {
  await connection();
  const today = kstDay();
  const yesterday = shiftDay(today, -1);
  const monthStart = `${today.slice(0, 7)}-01`;

  const [[bal], [chat], [don]] = await Promise.all([
    db.select({ stars: user.stars, grade: user.creatorGrade, founding: user.foundingStatus }).from(user).where(eq(user.id, userId)),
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
    founding: bal?.founding ?? "",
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
  /** 삭제한 캐릭터 (적립 기록은 남는다). 통계 화면이 없으므로 수익 화면에서 링크를 걸지 않는다 */
  deleted: boolean;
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
      deleted: sql<boolean>`${characters.status} = 'deleted'`,
      total: sql<number>`coalesce(sum(${creatorEarnings.stars}), 0)::int`,
      yesterday: sql<number>`coalesce(sum(${creatorEarnings.stars}) filter (where ${creatorEarnings.day} = ${yesterday}), 0)::int`,
      chats: sql<number>`coalesce(sum(${creatorEarnings.chats}), 0)::int`,
      lastDay: sql<string>`max(${creatorEarnings.day})`,
    })
    .from(creatorEarnings)
    .innerJoin(characters, eq(characters.id, creatorEarnings.characterId))
    .where(eq(creatorEarnings.creatorId, userId))
    .groupBy(characters.id, characters.name, characters.images, characters.isExclusive, characters.status)
    .orderBy(desc(sql`sum(${creatorEarnings.stars})`))
    .limit(100);
}

/**
 * 월별 정산 명세(정책안 v2.8 3.2): 대화 수익의 기준 유료 드립·제외분(보너스·개발용 드립)·평균 배분율과 후원·팬 유입·운영자 지급 플로린.
 * 대화 수익은 일일 정산 기록(creator_earnings), 나머지는 스타 원장(star_transactions)에서 센다.
 */
export async function listMonthlyStatements(userId: string, months = 6) {
  await connection();
  const today = kstDay();
  const firstMonth = shiftMonth(today.slice(0, 7), -(months - 1));
  const [chat, other] = await Promise.all([
    db
      .select({
        month: sql<string>`left(${creatorEarnings.day}, 7)`,
        paidSpent: sql<number>`coalesce(sum(${creatorEarnings.paidSpent}), 0)::int`,
        bonusSpent: sql<number>`coalesce(sum(${creatorEarnings.bonusSpent}), 0)::int`,
        stars: sql<number>`coalesce(sum(${creatorEarnings.stars}), 0)::int`,
      })
      .from(creatorEarnings)
      .where(and(eq(creatorEarnings.creatorId, userId), sql`${creatorEarnings.day} >= ${`${firstMonth}-01`}`))
      .groupBy(sql`left(${creatorEarnings.day}, 7)`),
    db
      .select({
        month: sql<string>`to_char(${starTransactions.createdAt} at time zone 'Asia/Seoul', 'YYYY-MM')`,
        donation: sql<number>`coalesce(sum(${starTransactions.amount}) filter (where ${starTransactions.type} = 'donation'), 0)::int`,
        fan: sql<number>`coalesce(sum(${starTransactions.amount}) filter (where ${starTransactions.type} = 'fan'), 0)::int`,
        admin: sql<number>`coalesce(sum(${starTransactions.amount}) filter (where ${starTransactions.type} = 'admin' and ${starTransactions.amount} > 0), 0)::int`,
      })
      .from(starTransactions)
      .where(and(eq(starTransactions.userId, userId), sql`${starTransactions.createdAt} >= ${kstStart(`${firstMonth}-01`).toISOString()}`))
      .groupBy(sql`to_char(${starTransactions.createdAt} at time zone 'Asia/Seoul', 'YYYY-MM')`),
  ]);
  const chatBy = new Map(chat.map((r) => [r.month, r]));
  const otherBy = new Map(other.map((r) => [r.month, r]));
  return Array.from({ length: months }, (_, i) => shiftMonth(today.slice(0, 7), -i))
    .map((month) => {
      const c = chatBy.get(month);
      const o = otherBy.get(month);
      return {
        month,
        paidSpent: c?.paidSpent ?? 0,
        bonusSpent: c?.bonusSpent ?? 0,
        chatStars: c?.stars ?? 0,
        /** 평균 배분율 (대화 수익 ÷ 기준 유료 드립) */
        rate: c && c.paidSpent > 0 ? c.stars / c.paidSpent : 0,
        donationStars: o?.donation ?? 0,
        fanStars: o?.fan ?? 0,
        adminStars: o?.admin ?? 0,
      };
    })
    // 팬 보상 환불만 있는 달이나 다른 항목과 상계되는 달도 원장에 남는다.
    .filter((m) => [m.paidSpent, m.bonusSpent, m.chatStars, m.donationStars, m.fanStars, m.adminStars].some((n) => n !== 0));
}

/** YYYY-MM에서 delta개월 이동 */
function shiftMonth(month: string, delta: number) {
  const d = new Date(`${month}-01T00:00:00Z`);
  d.setUTCMonth(d.getUTCMonth() + delta);
  return d.toISOString().slice(0, 7);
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
      withholding: payoutRequests.withholding,
      net: payoutRequests.net,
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

// ── 제작자 클럽: 파운딩·팬 유입·IP 트랙 (정책안 v2.8) ───────────────────

/** 파운딩 상태와 최근 90일 활동 여부 (lib/founding.ts) */
export async function getFoundingInfo(userId: string) {
  await connection();
  const [row] = await db
    .select({
      status: user.foundingStatus,
      cohort: user.foundingCohort,
      since: user.foundingSince,
      missMonths: user.foundingMissMonths,
    })
    .from(user)
    .where(eq(user.id, userId));
  if (!row?.status) return null;
  const active = await activeCreatorIds([userId]);
  return { ...row, status: row.status as FoundingStatus, activeRecently: active.has(userId) };
}

/** 팬 유입: 내 초대 코드로 가입한 사람 수, 지금 보상 기간인 사람 수, 이번 달 팬 유입 스타 */
export async function getFanStats(userId: string) {
  await connection();
  const monthStart = kstStart(`${kstDay().slice(0, 7)}-01`);
  const [[ref], [fan]] = await Promise.all([
    db
      .select({
        joined: sql<number>`count(*)::int`,
        active: sql<number>`(count(*) filter (where ${referrals.fanUntil} > now()))::int`,
      })
      .from(referrals)
      .where(eq(referrals.referrerId, userId)),
    db
      .select({ month: sql<number>`coalesce(sum(${starTransactions.amount}), 0)::int` })
      .from(starTransactions)
      .where(and(eq(starTransactions.userId, userId), eq(starTransactions.type, "fan"), gte(starTransactions.createdAt, monthStart))),
  ]);
  return { joined: ref?.joined ?? 0, active: ref?.active ?? 0, monthStars: fan?.month ?? 0 };
}

/**
 * ICONS IP 사업화 트랙 진입 조건(정책안 v2.8 3.3): 3개월 연속 모두 채워야 한다.
 * 2026-11-06 클로즈베타 제작자 모집 자료 값으로 올렸다(좋아요 5,000 → 10,000, 월 유료 크라운 50만 → 1,000만, 대화 이용자 500명은 그대로).
 */
export const IP_TRACK_GOALS = { likes: 10_000, paidSpent: 10_000_000, chatUsers: 500 } as const;

/**
 * 전체 공개 캐릭터별 IP 트랙 진행도: 누적 좋아요, 이번 달(KST) 유료 크라운 사용, 이번 달 대화한 고유 이용자.
 * 본인과 미확정·전액 환불 대화는 빼고, 보너스만 쓴 이용자도 센다.
 * 좋아요 진행도는 타인의 일반 계정 좋아요 수를 쓴다. 휴대폰 본인확인 여부는 조회하지 않는다.
 */
export async function listIpTrackProgress(userId: string) {
  await connection();
  const today = kstDay();
  const monthStart = `${today.slice(0, 7)}-01`;
  const nextMonth = `${shiftMonth(today.slice(0, 7), 1)}-01`;
  const mine = await db
    .select({ id: characters.id, name: characters.name, likes: characters.likeCount, imageUrl: coverImageUrl })
    .from(characters)
    .where(and(eq(characters.creatorId, userId), eq(characters.status, "published"), eq(characters.visibility, "public")))
    .orderBy(desc(characters.likeCount))
    .limit(30);
  if (!mine.length) return [];
  const ids = mine.map((c) => c.id);
  const usage = chatUsageByUser(and(
    inArray(pointTransactions.characterId, ids),
    ne(pointTransactions.userId, userId),
    gte(chatUsageAt, kstStart(monthStart).toISOString()),
    lt(chatUsageAt, kstStart(nextMonth).toISOString()),
  ));
  const [spent, users] = await Promise.all([
    db
      .select({ characterId: creatorEarnings.characterId, value: sql<number>`coalesce(sum(${creatorEarnings.paidSpent}), 0)::int` })
      .from(creatorEarnings)
      .where(and(inArray(creatorEarnings.characterId, ids), gte(creatorEarnings.day, monthStart), lt(creatorEarnings.day, nextMonth)))
      .groupBy(creatorEarnings.characterId),
    db
      .select({ characterId: usage.characterId, value: countDistinct(usage.userId) })
      .from(usage)
      .where(gt(usage.netChats, 0))
      .groupBy(usage.characterId),
  ]);
  const spentBy = new Map(spent.map((r) => [r.characterId, r.value]));
  const usersBy = new Map(users.map((r) => [r.characterId, r.value]));
  return mine.map((c) => ({ ...c, monthPaidSpent: spentBy.get(c.id) ?? 0, monthChatUsers: usersBy.get(c.id) ?? 0 }));
}
