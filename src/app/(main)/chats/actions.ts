"use server";

import { and, eq, inArray, sql } from "drizzle-orm";
import { refresh } from "next/cache";
import { z } from "zod";
import { db } from "@/db";
import { characters, chatRooms } from "@/db/schema";
import { fail, ok, type ActionResult } from "@/lib/actions/result";
import { isSuspended } from "@/lib/moderation-options";
import { accessibleWhere } from "@/lib/queries/characters";
import { RESUME_HINTS, type ResumeHint } from "@/lib/resume-hint";
import { getCurrentUser } from "@/lib/session";
import { queueRoomFiles } from "@/lib/storage-cleanup";

/** 대화방 삭제: 본인 방만. 메시지는 FK cascade로 함께 지워지고, 장면 이미지·음성 파일은 정기 작업이 저장소에서 지운다. */
export async function deleteRoom(roomId: string): Promise<ActionResult> {
  const res = await deleteRooms([roomId]);
  return res.ok ? ok(undefined) : res;
}

/** 대화방 여러 개 삭제 (채팅 목록 편집 모드) */
export async function deleteRooms(roomIds: string[]): Promise<ActionResult<{ deleted: number }>> {
  const current = await getCurrentUser();
  if (!current) return fail("로그인이 필요합니다");
  const parsed = z.array(z.string().uuid()).min(1).max(200).safeParse(roomIds);
  if (!parsed.success) return fail("잘못된 요청입니다");

  await queueRoomFiles(db, current.id, parsed.data);
  const removed = await db
    .delete(chatRooms)
    .where(and(inArray(chatRooms.id, parsed.data), eq(chatRooms.userId, current.id)))
    .returning({ id: chatRooms.id });
  if (removed.length === 0) return fail("대화방을 찾을 수 없어요");
  refresh();
  return ok({ deleted: removed.length });
}

/** 홈에서 이어볼 수 있는 본인 방만 고정한다. 원문 대신 정해진 다음 행동 중 하나만 허용한다. */
export async function saveResumeHint(roomId: string, hint: ResumeHint | null): Promise<ActionResult> {
  const current = await getCurrentUser();
  if (!current || isSuspended(current)) return fail("이 계정으로는 이어보기를 바꿀 수 없어요");
  const choice = z.enum(RESUME_HINTS).nullable().safeParse(hint);
  if (!choice.success || !z.string().uuid().safeParse(roomId).success) return fail("잘못된 요청입니다");
  const [saved] = await db.update(chatRooms)
    .set({ resumeHint: choice.data })
    .where(and(
      eq(chatRooms.id, roomId),
      eq(chatRooms.userId, current.id),
      sql`exists (select 1 from ${characters} where ${characters.id} = ${chatRooms.characterId} and ${accessibleWhere(current)})`,
    )).returning({ id: chatRooms.id });
  if (!saved) return fail("홈에 표시할 수 없는 대화방이에요");
  refresh();
  return ok(undefined);
}
