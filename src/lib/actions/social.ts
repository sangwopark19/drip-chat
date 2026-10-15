"use server";

import { and, eq, sql } from "drizzle-orm";
import { refresh } from "next/cache";
import { z } from "zod";
import { db } from "@/db";
import { characters, comments, follows, likes, reports } from "@/db/schema";
import { getCurrentUser } from "@/lib/session";
import { fail, ok, type ActionResult } from "./result";

const uuid = z.string().uuid();

export async function toggleLike(characterId: string): Promise<ActionResult<{ liked: boolean; likeCount: number }>> {
  const current = await getCurrentUser();
  if (!current) return fail("로그인이 필요합니다");
  if (!uuid.safeParse(characterId).success) return fail("잘못된 요청입니다");

  const removed = await db
    .delete(likes)
    .where(and(eq(likes.userId, current.id), eq(likes.characterId, characterId)))
    .returning();
  const liked = removed.length === 0;
  if (liked) await db.insert(likes).values({ userId: current.id, characterId }).onConflictDoNothing();
  const [row] = await db
    .update(characters)
    .set({ likeCount: sql`greatest(${characters.likeCount} + ${liked ? 1 : -1}, 0)` })
    .where(eq(characters.id, characterId))
    .returning({ likeCount: characters.likeCount });
  return ok({ liked, likeCount: row?.likeCount ?? 0 });
}

export async function toggleFollow(creatorId: string): Promise<ActionResult<{ following: boolean }>> {
  const current = await getCurrentUser();
  if (!current) return fail("로그인이 필요합니다");
  if (current.id === creatorId) return fail("자기 자신은 팔로우할 수 없어요");
  const removed = await db
    .delete(follows)
    .where(and(eq(follows.followerId, current.id), eq(follows.followingId, creatorId)))
    .returning();
  const following = removed.length === 0;
  if (following) await db.insert(follows).values({ followerId: current.id, followingId: creatorId }).onConflictDoNothing();
  refresh();
  return ok({ following });
}

const commentSchema = z.object({ characterId: uuid, content: z.string().trim().min(1, "내용을 입력하세요").max(500) });

export async function addComment(input: z.input<typeof commentSchema>): Promise<ActionResult> {
  const current = await getCurrentUser();
  if (!current) return fail("로그인이 필요합니다");
  const parsed = commentSchema.safeParse(input);
  if (!parsed.success) return fail(parsed.error.issues[0]?.message ?? "잘못된 입력입니다");
  await db.insert(comments).values({ ...parsed.data, userId: current.id });
  await db
    .update(characters)
    .set({ commentCount: sql`${characters.commentCount} + 1` })
    .where(eq(characters.id, parsed.data.characterId));
  refresh();
  return ok(undefined);
}

export async function deleteComment(commentId: string): Promise<ActionResult> {
  const current = await getCurrentUser();
  if (!current) return fail("로그인이 필요합니다");
  if (!uuid.safeParse(commentId).success) return fail("잘못된 요청입니다");
  const [row] = await db.select().from(comments).where(eq(comments.id, commentId));
  if (!row) return fail("댓글을 찾을 수 없습니다");
  if (row.userId !== current.id && current.role !== "admin") return fail("권한이 없습니다");
  await db.delete(comments).where(eq(comments.id, commentId));
  await db
    .update(characters)
    .set({ commentCount: sql`greatest(${characters.commentCount} - 1, 0)` })
    .where(eq(characters.id, row.characterId));
  refresh();
  return ok(undefined);
}

const reportSchema = z.object({
  targetType: z.enum(["character", "comment", "message"]),
  targetId: z.string().min(1).max(100),
  reason: z.string().trim().min(1).max(500),
});

export async function report(input: z.input<typeof reportSchema>): Promise<ActionResult> {
  const current = await getCurrentUser();
  if (!current) return fail("로그인이 필요합니다");
  const parsed = reportSchema.safeParse(input);
  if (!parsed.success) return fail("신고 사유를 입력하세요");
  await db
    .insert(reports)
    .values({ ...parsed.data, reporterId: current.id })
    .onConflictDoNothing();
  return ok(undefined);
}
