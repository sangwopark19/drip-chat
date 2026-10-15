"use server";

import { and, eq } from "drizzle-orm";
import { refresh } from "next/cache";
import { z } from "zod";
import { db } from "@/db";
import { contentBlocks, user, userBlocks } from "@/db/schema";
import { getCurrentUser } from "@/lib/session";
import { fail, ok, type ActionResult } from "./result";

/** 사용자(크리에이터) 차단 토글. 차단하면 그 사람의 캐릭터·댓글·게시글이 보이지 않는다. */
export async function toggleUserBlock(targetId: string): Promise<ActionResult<{ blocked: boolean }>> {
  const current = await getCurrentUser();
  if (!current) return fail("로그인이 필요합니다");
  if (!targetId || targetId === current.id) return fail("자기 자신은 차단할 수 없어요");
  const [target] = await db.select({ id: user.id }).from(user).where(eq(user.id, targetId));
  if (!target) return fail("사용자를 찾을 수 없어요");
  const removed = await db
    .delete(userBlocks)
    .where(and(eq(userBlocks.blockerId, current.id), eq(userBlocks.blockedId, targetId)))
    .returning();
  const blocked = removed.length === 0;
  if (blocked) await db.insert(userBlocks).values({ blockerId: current.id, blockedId: targetId }).onConflictDoNothing();
  refresh();
  return ok({ blocked });
}

const contentSchema = z.object({
  kind: z.enum(["character", "tag"]),
  value: z.string().trim().min(1).max(100),
});

/** 캐릭터·태그 차단 토글 */
export async function toggleContentBlock(input: z.input<typeof contentSchema>): Promise<ActionResult<{ blocked: boolean }>> {
  const current = await getCurrentUser();
  if (!current) return fail("로그인이 필요합니다");
  const parsed = contentSchema.safeParse(input);
  if (!parsed.success) return fail("잘못된 요청입니다");
  const { kind, value } = parsed.data;
  const removed = await db
    .delete(contentBlocks)
    .where(and(eq(contentBlocks.userId, current.id), eq(contentBlocks.kind, kind), eq(contentBlocks.value, value)))
    .returning();
  const blocked = removed.length === 0;
  if (blocked) await db.insert(contentBlocks).values({ userId: current.id, kind, value }).onConflictDoNothing();
  refresh();
  return ok({ blocked });
}
