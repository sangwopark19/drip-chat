"use server";

import { and, count, eq, sql } from "drizzle-orm";
import { refresh } from "next/cache";
import { after } from "next/server";
import { z } from "zod";
import { db } from "@/db";
import { characters, commentLikes, comments, follows, likes, reports, user, userBlocks } from "@/db/schema";
import { checkBadges } from "@/lib/badges";
import { countsTowardStats } from "@/lib/discover";
import { withJosa } from "@/lib/josa";
import { REPORT_REASONS, REPORT_TARGETS, isBlockedBetween, isSuspended, type ReportReason } from "@/lib/moderation";
import { notify } from "@/lib/notifications";
import { canViewCharacter, coverImageUrl } from "@/lib/queries/characters";
import { rateLimit } from "@/lib/rate-limit";
import { reviewMessageReport, reportInput } from "@/lib/access/reports";
import { canSeeAdult, getCurrentUser } from "@/lib/session";
import { fail, ok, type ActionResult } from "./result";

const uuid = z.string().uuid();

/** 댓글 최대 길이 (components/character/comments.tsx와 같게 유지) */
const COMMENT_MAX = 500;

const excerpt = (text: string, max = 60) => (text.length > max ? `${text.slice(0, max)}…` : text);

export async function toggleLike(characterId: string): Promise<ActionResult<{ liked: boolean; likeCount: number }>> {
  const current = await getCurrentUser();
  if (!current) return fail("로그인이 필요합니다");
  if (!uuid.safeParse(characterId).success) return fail("잘못된 요청입니다");

  const [character] = await db
    .select({
      id: characters.id,
      name: characters.name,
      creatorId: characters.creatorId,
      image: coverImageUrl,
      status: characters.status,
      visibility: characters.visibility,
      moderation: characters.moderation,
      reviewStatus: characters.reviewStatus,
      isAdult: characters.isAdult,
    })
    .from(characters)
    .where(eq(characters.id, characterId));
  // 볼 수 없는 캐릭터(비공개·심사 중·성인 게이트)와 차단 관계에서는 좋아요를 누를 수 없다.
  if (!character || !canViewCharacter(character, current)) return fail("캐릭터를 찾을 수 없어요");
  if (character.creatorId !== current.id && (await isBlockedBetween(current.id, character.creatorId))) {
    return fail("이 캐릭터에는 좋아요를 누를 수 없어요");
  }

  const removed = await db
    .delete(likes)
    .where(and(eq(likes.userId, current.id), eq(likes.characterId, characterId)))
    .returning();
  const liked = removed.length === 0;
  const inserted = liked ? await db.insert(likes).values({ userId: current.id, characterId }).onConflictDoNothing().returning() : [];
  // 동시 요청에서도 실제로 바뀐 행 수만큼만 카운트를 바꾼다.
  // 제작자 본인·운영 계정의 좋아요는 관심 목록에만 남기고 좋아요 수에는 세지 않는다.
  const delta = !countsTowardStats(current, character.creatorId) ? 0 : liked ? inserted.length : -removed.length;
  const [row] = await db
    .update(characters)
    .set({ likeCount: sql`greatest(${characters.likeCount} + ${delta}, 0)` })
    .where(eq(characters.id, characterId))
    .returning({ likeCount: characters.likeCount });

  if (liked && character.creatorId !== current.id) {
    after(async () => {
      // 좋아요를 껐다 켜도 하루에 한 번만 알린다.
      if (await rateLimit(`notify:like:${current.id}:${characterId}`, 1, 86_400)) {
        await notify(character.creatorId, {
          type: "like",
          title: `${current.name}님이 ${withJosa(`'${character.name}'`, "을")} 좋아해요`,
          href: `/character/${characterId}`,
          imageUrl: character.image,
        });
      }
      await checkBadges(character.creatorId, "like");
    });
  }
  return ok({ liked, likeCount: row?.likeCount ?? 0 });
}

export async function toggleFollow(creatorId: string): Promise<ActionResult<{ following: boolean }>> {
  const current = await getCurrentUser();
  if (!current) return fail("로그인이 필요합니다");
  if (current.id === creatorId) return fail("자기 자신은 팔로우할 수 없어요");
  if (!creatorId || creatorId.length > 64) return fail("잘못된 요청입니다");
  const [target] = await db.select({ id: user.id }).from(user).where(eq(user.id, creatorId));
  if (!target) return fail("사용자를 찾을 수 없어요");

  const removed = await db
    .delete(follows)
    .where(and(eq(follows.followerId, current.id), eq(follows.followingId, creatorId)))
    .returning();
  const following = removed.length === 0;
  if (following) {
    if (await isBlockedBetween(current.id, creatorId)) return fail("차단 관계인 사용자는 팔로우할 수 없어요");
    await db.insert(follows).values({ followerId: current.id, followingId: creatorId }).onConflictDoNothing();
    after(async () => {
      if (await rateLimit(`notify:follow:${current.id}:${creatorId}`, 1, 86_400)) {
        await notify(creatorId, {
          type: "follow",
          title: `${current.name}님이 나를 팔로우했어요`,
          href: `/creator/${current.id}`,
          imageUrl: current.image,
        });
      }
      await checkBadges(creatorId, "follow");
    });
  }
  refresh();
  return ok({ following });
}

// ── 캐릭터 댓글 ────────────────────────────────────────────────────────

const commentSchema = z.object({
  characterId: uuid,
  content: z.string().trim().min(1, "내용을 입력하세요").max(COMMENT_MAX, `댓글은 ${COMMENT_MAX}자까지 쓸 수 있어요`),
  parentId: uuid.optional(),
});

export async function addComment(input: z.input<typeof commentSchema>): Promise<ActionResult> {
  const current = await getCurrentUser();
  if (!current) return fail("로그인이 필요합니다");
  if (isSuspended(current)) return fail("이용이 제한된 계정은 댓글을 남길 수 없어요");
  const parsed = commentSchema.safeParse(input);
  if (!parsed.success) return fail(parsed.error.issues[0]?.message ?? "잘못된 입력입니다");
  const { characterId, content, parentId } = parsed.data;

  const [character] = await db
    .select({
      id: characters.id,
      name: characters.name,
      creatorId: characters.creatorId,
      status: characters.status,
      visibility: characters.visibility,
      moderation: characters.moderation,
      reviewStatus: characters.reviewStatus,
      isAdult: characters.isAdult,
    })
    .from(characters)
    .where(eq(characters.id, characterId));
  if (!character || character.status === "deleted") return fail("캐릭터를 찾을 수 없어요");
  if (character.moderation !== "violated" && !canViewCharacter(character, current)) return fail("캐릭터를 찾을 수 없어요");
  if (character.moderation === "violated") return fail("운영 정책에 따라 댓글을 남길 수 없는 캐릭터예요");

  // 제작자가 나를 차단했으면 이 캐릭터에 댓글을 남길 수 없다.
  if (character.creatorId !== current.id) {
    const [blockedByCreator] = await db
      .select({ id: userBlocks.blockerId })
      .from(userBlocks)
      .where(and(eq(userBlocks.blockerId, character.creatorId), eq(userBlocks.blockedId, current.id)))
      .limit(1);
    if (blockedByCreator) return fail("이 캐릭터에는 댓글을 남길 수 없어요");
  }

  let parent: { id: string; userId: string; content: string } | undefined;
  if (parentId) {
    const [row] = await db
      .select({ id: comments.id, userId: comments.userId, content: comments.content, characterId: comments.characterId, parentId: comments.parentId })
      .from(comments)
      .where(eq(comments.id, parentId));
    if (!row || row.characterId !== characterId) return fail("답글을 달 댓글을 찾을 수 없어요");
    if (row.parentId) return fail("답글에는 답글을 달 수 없어요");
    if (row.userId !== current.id && (await isBlockedBetween(current.id, row.userId))) {
      return fail("이 댓글에는 답글을 남길 수 없어요");
    }
    parent = row;
  }

  if (!(await rateLimit(`comment:${current.id}`, 10, 60))) return fail("댓글을 너무 자주 남기고 있어요. 잠시 후 다시 시도해 주세요");

  await db.insert(comments).values({ characterId, content, parentId: parent?.id ?? null, userId: current.id });
  await db
    .update(characters)
    .set({ commentCount: sql`${characters.commentCount} + 1` })
    .where(eq(characters.id, characterId));

  after(async () => {
    const href = `/character/${characterId}?tab=comments`;
    if (parent) {
      if (parent.userId !== current.id) {
        await notify(parent.userId, {
          type: "comment",
          title: `${current.name}님이 내 댓글에 답글을 남겼어요`,
          body: excerpt(content),
          href,
        });
      }
    } else if (character.creatorId !== current.id) {
      await notify(character.creatorId, {
        type: "comment",
        title: `${current.name}님이 '${character.name}'에 댓글을 남겼어요`,
        body: excerpt(content),
        href,
      });
    }
  });
  refresh();
  return ok(undefined);
}

const editSchema = z.object({
  commentId: uuid,
  content: z.string().trim().min(1, "내용을 입력하세요").max(COMMENT_MAX, `댓글은 ${COMMENT_MAX}자까지 쓸 수 있어요`),
});

/** 댓글 수정: 작성자만 */
export async function editComment(input: z.input<typeof editSchema>): Promise<ActionResult> {
  const current = await getCurrentUser();
  if (!current) return fail("로그인이 필요합니다");
  if (isSuspended(current)) return fail("이용이 정지된 계정이에요");
  const parsed = editSchema.safeParse(input);
  if (!parsed.success) return fail(parsed.error.issues[0]?.message ?? "잘못된 입력입니다");
  const [row] = await db.select({ userId: comments.userId }).from(comments).where(eq(comments.id, parsed.data.commentId));
  if (!row) return fail("댓글을 찾을 수 없어요");
  if (row.userId !== current.id) return fail("내가 쓴 댓글만 수정할 수 있어요");
  await db
    .update(comments)
    .set({ content: parsed.data.content, editedAt: new Date() })
    .where(eq(comments.id, parsed.data.commentId));
  refresh();
  return ok(undefined);
}

/** 댓글 삭제: 작성자·캐릭터 제작자·관리자. 원 댓글을 지우면 답글도 함께 지워진다. */
export async function deleteComment(commentId: string): Promise<ActionResult> {
  const current = await getCurrentUser();
  if (!current) return fail("로그인이 필요합니다");
  if (!uuid.safeParse(commentId).success) return fail("잘못된 요청입니다");
  const [row] = await db
    .select({ id: comments.id, userId: comments.userId, characterId: comments.characterId, creatorId: characters.creatorId })
    .from(comments)
    .innerJoin(characters, eq(characters.id, comments.characterId))
    .where(eq(comments.id, commentId));
  if (!row) return fail("댓글을 찾을 수 없어요");
  if (row.userId !== current.id && row.creatorId !== current.id && current.role !== "admin") return fail("권한이 없습니다");

  const [replies] = await db.select({ value: count() }).from(comments).where(eq(comments.parentId, commentId));
  await db.delete(comments).where(eq(comments.id, commentId));
  await db
    .update(characters)
    .set({ commentCount: sql`greatest(${characters.commentCount} - ${1 + (replies?.value ?? 0)}, 0)` })
    .where(eq(characters.id, row.characterId));
  refresh();
  return ok(undefined);
}

/** 제작자 고정/해제. 캐릭터마다 원 댓글 하나만 고정된다. */
export async function toggleCommentPin(commentId: string): Promise<ActionResult<{ pinned: boolean }>> {
  const current = await getCurrentUser();
  if (!current) return fail("로그인이 필요합니다");
  if (!uuid.safeParse(commentId).success) return fail("잘못된 요청입니다");
  const [row] = await db
    .select({
      id: comments.id,
      pinned: comments.pinned,
      parentId: comments.parentId,
      characterId: comments.characterId,
      creatorId: characters.creatorId,
    })
    .from(comments)
    .innerJoin(characters, eq(characters.id, comments.characterId))
    .where(eq(comments.id, commentId));
  if (!row) return fail("댓글을 찾을 수 없어요");
  if (row.creatorId !== current.id && current.role !== "admin") return fail("캐릭터 제작자만 고정할 수 있어요");
  if (row.parentId) return fail("답글은 고정할 수 없어요");

  const pinned = !row.pinned;
  await db.transaction(async (tx) => {
    if (pinned) {
      await tx
        .update(comments)
        .set({ pinned: false })
        .where(and(eq(comments.characterId, row.characterId), eq(comments.pinned, true)));
    }
    await tx.update(comments).set({ pinned }).where(eq(comments.id, commentId));
  });
  refresh();
  return ok({ pinned });
}

export async function toggleCommentLike(commentId: string): Promise<ActionResult<{ liked: boolean; likeCount: number }>> {
  const current = await getCurrentUser();
  if (!current) return fail("로그인이 필요합니다");
  if (!uuid.safeParse(commentId).success) return fail("잘못된 요청입니다");
  const [exists] = await db.select({ id: comments.id }).from(comments).where(eq(comments.id, commentId));
  if (!exists) return fail("댓글을 찾을 수 없어요");

  const removed = await db
    .delete(commentLikes)
    .where(and(eq(commentLikes.userId, current.id), eq(commentLikes.commentId, commentId)))
    .returning();
  const liked = removed.length === 0;
  const inserted = liked ? await db.insert(commentLikes).values({ userId: current.id, commentId }).onConflictDoNothing().returning() : [];
  // 동시 요청에서도 실제로 바뀐 행 수만큼만 카운트를 바꾼다.
  const delta = liked ? inserted.length : -removed.length;
  const [row] = await db
    .update(comments)
    .set({ likeCount: sql`greatest(${comments.likeCount} + ${delta}, 0)` })
    .where(eq(comments.id, commentId))
    .returning({ likeCount: comments.likeCount });
  return ok({ liked, likeCount: row?.likeCount ?? 0 });
}

// ── 신고 ───────────────────────────────────────────────────────────────

const reportSchema = z.object({
  targetType: z.enum(REPORT_TARGETS),
  targetId: z.string().min(1).max(100),
  reason: z.enum(REPORT_REASONS.map((r) => r.value) as [ReportReason, ...ReportReason[]]),
  detail: z.string().trim().max(500).optional(),
});

/** 답변은 선택한 시점의 사본만 전달한다. 다른 신고 유형은 기존 경로로 보낸다. */
export async function reportMessage(input: {
  targetId: string; reason: ReportReason; detail?: string; selectedIds: string[]; previewProof?: string;
}) {
  const current = await getCurrentUser();
  if (!current || isSuspended(current)) return fail("로그인 상태를 다시 확인해 주세요.");
  const parsed = reportInput.safeParse({
    target: { kind: "message", id: input?.targetId, version: "web" }, selectedIds: input?.selectedIds,
    reason: input?.reason, detail: input?.detail, previewProof: input?.previewProof,
  });
  if (!parsed.success) return fail("신고 사유와 전달할 대화를 확인해 주세요.");
  const result = await reviewMessageReport(db, current.id, parsed.data, { kind: "web", canSeeAdult: canSeeAdult(current) });
  return result ? ok(result) : fail("대화가 바뀌었거나 확인 시간이 지났어요. 다시 확인해 주세요.");
}

/** 신고 접수. 같은 대상은 사용자당 한 번만 접수된다. */
export async function report(input: z.input<typeof reportSchema>): Promise<ActionResult<{ duplicated: boolean }>> {
  const current = await getCurrentUser();
  if (!current) return fail("로그인이 필요합니다");
  if (isSuspended(current)) return fail("이용이 정지된 계정이에요");
  const parsed = reportSchema.safeParse(input);
  if (!parsed.success) return fail("신고 사유를 선택하세요");
  if (parsed.data.targetType === "message") return fail("신고할 대화를 먼저 확인해 주세요.");
  if (parsed.data.reason === "other" && !parsed.data.detail) return fail("기타 사유를 적어 주세요");
  const inserted = await db
    .insert(reports)
    .values({ ...parsed.data, detail: parsed.data.detail ?? "", reporterId: current.id })
    .onConflictDoNothing()
    .returning({ id: reports.id });
  return ok({ duplicated: inserted.length === 0 });
}
