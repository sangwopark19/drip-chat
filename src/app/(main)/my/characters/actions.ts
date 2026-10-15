"use server";

import { and, eq } from "drizzle-orm";
import { refresh } from "next/cache";
import { z } from "zod";
import { db } from "@/db";
import { characters } from "@/db/schema";
import { fail, ok, type ActionResult } from "@/lib/actions/result";
import { getCurrentUser } from "@/lib/session";

/** 내 캐릭터 삭제: 제작자 본인만. 대화방·태그·좋아요·댓글은 FK cascade로 함께 지워진다. */
export async function deleteMyCharacter(id: string): Promise<ActionResult> {
  const current = await getCurrentUser();
  if (!current) return fail("로그인이 필요합니다");
  if (!z.string().uuid().safeParse(id).success) return fail("잘못된 요청입니다");

  const removed = await db
    .delete(characters)
    .where(and(eq(characters.id, id), eq(characters.creatorId, current.id)))
    .returning({ id: characters.id });
  if (removed.length === 0) return fail("캐릭터를 찾을 수 없어요");
  refresh();
  return ok(undefined);
}
