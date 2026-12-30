import { currentRoomMode } from "@/lib/chat/room-mode";
import "server-only";
import { and, asc, desc, eq, inArray, isNull, ne, notInArray, or, sql } from "drizzle-orm";
import { connection } from "next/server";
import { db } from "@/db";
import { characters, characterTags, chatRooms, tags, commentLikes, comments, contentBlocks, user, userBadges, userBlocks } from "@/db/schema";
import type { BadgeView, GradeView } from "@/components/badges/user-badge";
import { findBadge } from "@/lib/badges";
import { gradeInfo } from "@/lib/creator";
import { blockedUserIds } from "@/lib/moderation";
import { pairingsFor } from "@/lib/pairing";
import { cardColumns, listableWhere, listCharacters, pairingPreferenceWhere, romanceWhere, type CharacterCardData } from "@/lib/queries/characters";
import type { CurrentUser } from "@/lib/session";

/** 배지 ID → 화면용 배지 (클라이언트 컴포넌트에 넘길 수 있는 형태) */
export function badgeView(id: string | null | undefined): BadgeView | null {
  const badge = findBadge(id);
  return badge ? { id: badge.id, name: badge.name, emoji: badge.emoji, description: badge.description } : null;
}

export function gradeView(id: string | null | undefined): GradeView | null {
  if (!id || id === "none") return null;
  const g = gradeInfo(id);
  return g.id === "none" ? null : { id: g.id, label: g.label };
}

// ── 캐릭터 댓글 ────────────────────────────────────────────────────────

export type CommentSort = "new" | "likes";

export type CommentView = {
  id: string;
  parentId: string | null;
  content: string;
  createdAt: Date;
  editedAt: Date | null;
  pinned: boolean;
  likeCount: number;
  liked: boolean;
  donationAmount: number;
  user: { id: string; name: string; image: string | null; badge: BadgeView | null };
  /** 캐릭터 제작자가 쓴 댓글 */
  isCreator: boolean;
  /** 내가 차단한 사용자의 댓글 (내용을 보내지 않는다) */
  blocked: boolean;
  replies: CommentView[];
};

const commentColumns = {
  id: comments.id,
  parentId: comments.parentId,
  content: comments.content,
  createdAt: comments.createdAt,
  editedAt: comments.editedAt,
  pinned: comments.pinned,
  likeCount: comments.likeCount,
  donationAmount: comments.donationAmount,
  userId: user.id,
  userName: user.name,
  userImage: user.image,
  userBadge: user.representativeBadge,
};

type CommentRow = {
  id: string;
  parentId: string | null;
  content: string;
  createdAt: Date;
  editedAt: Date | null;
  pinned: boolean;
  likeCount: number;
  donationAmount: number;
  userId: string;
  userName: string;
  userImage: string | null;
  userBadge: string | null;
};

/**
 * 캐릭터 댓글: 고정 댓글 먼저, 그다음 정렬 기준. 답글은 1단계이며 오래된 순.
 * 내가 차단한 사용자의 댓글은 내용 없이 blocked로 표시한다.
 */
export async function listCharacterComments(opts: {
  characterId: string;
  creatorId: string;
  viewer: CurrentUser | null;
  sort?: CommentSort;
  limit?: number;
}): Promise<CommentView[]> {
  await connection();
  const order =
    opts.sort === "likes"
      ? [desc(comments.pinned), desc(comments.likeCount), desc(comments.createdAt)]
      : [desc(comments.pinned), desc(comments.createdAt)];

  const top = await db
    .select(commentColumns)
    .from(comments)
    .innerJoin(user, eq(user.id, comments.userId))
    .where(and(eq(comments.characterId, opts.characterId), isNull(comments.parentId)))
    .orderBy(...order)
    .limit(opts.limit ?? 100);
  if (!top.length) return [];

  const replies = await db
    .select(commentColumns)
    .from(comments)
    .innerJoin(user, eq(user.id, comments.userId))
    .where(
      inArray(
        comments.parentId,
        top.map((c) => c.id),
      ),
    )
    .orderBy(asc(comments.createdAt));

  const allIds = [...top, ...replies].map((c) => c.id);
  const [likedRows, blocked] = await Promise.all([
    opts.viewer
      ? db
          .select({ id: commentLikes.commentId })
          .from(commentLikes)
          .where(and(eq(commentLikes.userId, opts.viewer.id), inArray(commentLikes.commentId, allIds)))
      : Promise.resolve([]),
    opts.viewer ? blockedUserIds(opts.viewer.id) : Promise.resolve([]),
  ]);
  const likedSet = new Set(likedRows.map((r) => r.id));
  const blockedSet = new Set(blocked);

  const toView = (c: CommentRow): CommentView => {
    const isBlocked = blockedSet.has(c.userId);
    return {
      id: c.id,
      parentId: c.parentId,
      content: isBlocked ? "" : c.content,
      createdAt: c.createdAt,
      editedAt: c.editedAt,
      pinned: c.pinned,
      likeCount: c.likeCount,
      liked: likedSet.has(c.id),
      donationAmount: c.donationAmount,
      user: {
        id: c.userId,
        name: isBlocked ? "차단한 사용자" : c.userName,
        image: isBlocked ? null : c.userImage,
        badge: isBlocked ? null : badgeView(c.userBadge),
      },
      isCreator: c.userId === opts.creatorId,
      blocked: isBlocked,
      replies: [],
    };
  };

  const byParent = new Map<string, CommentView[]>();
  for (const r of replies) {
    if (!r.parentId) continue;
    const list = byParent.get(r.parentId) ?? [];
    list.push(toView(r));
    byParent.set(r.parentId, list);
  }
  return top.map((c) => ({ ...toView(c), replies: byParent.get(c.id) ?? [] }));
}

// ── 차단 상태 ──────────────────────────────────────────────────────────

/** 캐릭터 프로필에서 쓰는 차단 관계 */
export async function characterBlockState(viewerId: string, characterId: string, creatorId: string) {
  await connection();
  const [charBlock, userRows] = await Promise.all([
    db
      .select({ value: contentBlocks.value })
      .from(contentBlocks)
      .where(and(eq(contentBlocks.userId, viewerId), eq(contentBlocks.kind, "character"), eq(contentBlocks.value, characterId)))
      .limit(1),
    viewerId === creatorId
      ? Promise.resolve([])
      : db
          .select({ blockerId: userBlocks.blockerId })
          .from(userBlocks)
          .where(
            or(
              and(eq(userBlocks.blockerId, viewerId), eq(userBlocks.blockedId, creatorId)),
              and(eq(userBlocks.blockerId, creatorId), eq(userBlocks.blockedId, viewerId)),
            ),
          ),
  ]);
  return {
    characterBlocked: charBlock.length > 0,
    creatorBlocked: userRows.some((r) => r.blockerId === viewerId),
    blockedByCreator: userRows.some((r) => r.blockerId === creatorId),
  };
}

/** 두 사용자 사이 차단 방향 */
export async function userBlockState(viewerId: string, targetId: string) {
  await connection();
  if (viewerId === targetId) return { blockedByMe: false, blockedMe: false };
  const rows = await db
    .select({ blockerId: userBlocks.blockerId })
    .from(userBlocks)
    .where(
      or(
        and(eq(userBlocks.blockerId, viewerId), eq(userBlocks.blockedId, targetId)),
        and(eq(userBlocks.blockerId, targetId), eq(userBlocks.blockedId, viewerId)),
      ),
    );
  return { blockedByMe: rows.some((r) => r.blockerId === viewerId), blockedMe: rows.some((r) => r.blockerId === targetId) };
}

// ── 관련 캐릭터 ────────────────────────────────────────────────────────

/** 같은 제작자의 다른 공개 캐릭터 */
export async function creatorOtherCharacters(opts: { viewer: CurrentUser | null; creatorId: string; excludeId: string; limit?: number }) {
  return listCharacters({
    viewer: opts.viewer,
    creatorId: opts.creatorId,
    excludeIds: [opts.excludeId],
    sort: "popular",
    limit: opts.limit ?? 12,
  });
}

/** 같은 관계 장르 안에서 처음 만나는 작품과 실제로 겹치는 소재를 우선한다. */
export async function recommendedCharacters(opts: {
  viewer: CurrentUser | null;
  characterId: string;
  creatorId: string;
  categoryId: string | null;
  tags: string[];
  pairing?: string;
  limit?: number;
}): Promise<CharacterCardData[]> {
  await connection();
  const { viewer, categoryId } = opts;
  const names = opts.tags.filter(name => !/^(bl|hl|gl)$/i.test(name));
  const overlaps = db.select({ id: characterTags.characterId, count: sql<number>`count(*)`.as("matched") })
    .from(characterTags)
    .innerJoin(tags, eq(tags.id, characterTags.tagId))
    .where(inArray(tags.name, names))
    .groupBy(characterTags.characterId)
    .as("overlaps");
  const matches = sql`coalesce(${overlaps.count}, 0)`;
  const sameCategory = categoryId ? eq(characters.categoryId, categoryId) : sql`false`;
  const paired = opts.pairing === "both" ? ["both", "bl", "hl"] : pairingsFor(opts.pairing);
  const samePairing = paired ? inArray(characters.pairing, paired) : undefined;
  // 한 장르에 한 작품만 있어도 다른 커플링을 끼워 넣지 않고, 미지정 로맨스나 소재가 겹치는 미지정 작품을 뒤에 잇는다.
  const eligible = samePairing
    ? or(samePairing, and(eq(characters.pairing, "none"), or(romanceWhere(), sameCategory, sql`${matches} > 0`)))
    : pairingPreferenceWhere(viewer?.preferredPairing);
  const unread = viewer ? notInArray(characters.id, db.select({ id: chatRooms.characterId }).from(chatRooms)
    .where(and(eq(chatRooms.userId, viewer.id), currentRoomMode(viewer.id)))) : null;
  return db.select(cardColumns)
    .from(characters)
    .innerJoin(user, eq(user.id, characters.creatorId))
    .leftJoin(overlaps, eq(overlaps.id, characters.id))
    .where(and(
      listableWhere(viewer), eligible, ne(characters.id, opts.characterId), ne(characters.creatorId, opts.creatorId),
      viewer ? ne(characters.creatorId, viewer.id) : undefined,
    ))
    .orderBy(
      ...(samePairing ? [desc(samePairing)] : []),
      ...(unread ? [desc(unread)] : []),
      desc(matches), desc(sql`coalesce(${sameCategory}, false)`), desc(characters.chatCount), desc(characters.publishedAt),
    )
    .limit(opts.limit ?? 12);
}

// ── 배지 ───────────────────────────────────────────────────────────────

export async function listUserBadges(userId: string) {
  await connection();
  const rows = await db
    .select({ badgeId: userBadges.badgeId, earnedAt: userBadges.earnedAt })
    .from(userBadges)
    .where(eq(userBadges.userId, userId));
  return new Map(rows.map((r) => [r.badgeId, r.earnedAt]));
}

/** 닉네임 옆에 붙일 대표 배지·제작자 등급 */
export async function userBadgeInfo(userId: string) {
  await connection();
  const [row] = await db
    .select({ badge: user.representativeBadge, grade: user.creatorGrade })
    .from(user)
    .where(eq(user.id, userId));
  return { badge: badgeView(row?.badge), grade: gradeView(row?.grade) };
}
