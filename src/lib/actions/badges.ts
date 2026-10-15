"use server";

import { and, eq } from "drizzle-orm";
import { refresh } from "next/cache";
import { db } from "@/db";
import { user, userBadges } from "@/db/schema";
import { findBadge } from "@/lib/badges";
import { getCurrentUser } from "@/lib/session";
import { fail, ok, type ActionResult } from "./result";

/** 대표 배지 설정. null이면 해제한다. 획득한 배지만 고를 수 있다. */
export async function setRepresentativeBadge(badgeId: string | null): Promise<ActionResult> {
  const current = await getCurrentUser();
  if (!current) return fail("로그인이 필요합니다");
  if (badgeId !== null) {
    if (!findBadge(badgeId)) return fail("배지를 찾을 수 없어요");
    const [owned] = await db
      .select({ id: userBadges.badgeId })
      .from(userBadges)
      .where(and(eq(userBadges.userId, current.id), eq(userBadges.badgeId, badgeId)));
    if (!owned) return fail("아직 받지 않은 배지예요");
  }
  await db.update(user).set({ representativeBadge: badgeId }).where(eq(user.id, current.id));
  refresh();
  return ok(undefined);
}
