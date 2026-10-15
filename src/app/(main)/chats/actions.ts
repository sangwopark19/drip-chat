"use server";

import { and, eq } from "drizzle-orm";
import { refresh } from "next/cache";
import { z } from "zod";
import { db } from "@/db";
import { chatRooms } from "@/db/schema";
import { fail, ok, type ActionResult } from "@/lib/actions/result";
import { getCurrentUser } from "@/lib/session";

/** 대화방 삭제: 본인 방만. 메시지는 FK cascade로 함께 지워진다. */
export async function deleteRoom(roomId: string): Promise<ActionResult> {
  const current = await getCurrentUser();
  if (!current) return fail("로그인이 필요합니다");
  if (!z.string().uuid().safeParse(roomId).success) return fail("잘못된 요청입니다");

  const removed = await db
    .delete(chatRooms)
    .where(and(eq(chatRooms.id, roomId), eq(chatRooms.userId, current.id)))
    .returning({ id: chatRooms.id });
  if (removed.length === 0) return fail("대화방을 찾을 수 없어요");
  refresh();
  return ok(undefined);
}
