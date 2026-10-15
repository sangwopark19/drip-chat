"use server";

import { and, eq, inArray } from "drizzle-orm";
import { refresh } from "next/cache";
import { z } from "zod";
import { db } from "@/db";
import { chatRooms } from "@/db/schema";
import { fail, ok, type ActionResult } from "@/lib/actions/result";
import { getCurrentUser } from "@/lib/session";

/** 대화방 삭제: 본인 방만. 메시지는 FK cascade로 함께 지워진다. */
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

  const removed = await db
    .delete(chatRooms)
    .where(and(inArray(chatRooms.id, parsed.data), eq(chatRooms.userId, current.id)))
    .returning({ id: chatRooms.id });
  if (removed.length === 0) return fail("대화방을 찾을 수 없어요");
  refresh();
  return ok({ deleted: removed.length });
}
