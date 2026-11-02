"use server";

import { eq } from "drizzle-orm";
import { refresh } from "next/cache";
import { db } from "@/db";
import { user } from "@/db/schema";
import { fail, ok, type ActionResult } from "@/lib/actions/result";
import { atLeast } from "@/lib/club-tiers";
import { getCurrentUser } from "@/lib/session";

/** 다른 이용자에게 '서포터' 배지를 보일지 정한다. 남작 이상만 켤 수 있다(결제 등급 자체는 본인에게만 보인다) */
export async function setSupporterBadge(on: boolean): Promise<ActionResult> {
  const current = await getCurrentUser();
  if (!current) return fail("로그인이 필요합니다");
  if (typeof on !== "boolean") return fail("잘못된 요청입니다");
  if (on && !atLeast(current.clubTier, "baron")) return fail("남작 등급부터 서포터 배지를 쓸 수 있어요");
  await db.update(user).set({ supporterBadge: on }).where(eq(user.id, current.id));
  refresh();
  return ok(undefined);
}
