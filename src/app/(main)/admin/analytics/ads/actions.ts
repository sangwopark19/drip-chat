"use server";

import { and, eq, sql } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { db } from "@/db";
import { adDailyCosts } from "@/db/schema";
import { currentAdmin, logAdminAction, NOT_ADMIN } from "@/lib/actions/admin-guard";
import { fail, ok } from "@/lib/actions/result";
import { CREATIVES } from "@/lib/ads/creatives";
import { kstDay, shiftDay } from "@/lib/points";

const amount = z.int().min(0).max(99_999_999_999).nullable();
const patch = z.strictObject({
  day: z.iso.date(),
  updates: z.array(z.strictObject({ creative: z.enum(Object.keys(CREATIVES)), amount, previous: amount }))
    .min(1).max(Object.keys(CREATIVES).length),
});

export async function saveAdCosts(input: unknown) {
  const admin = await currentAdmin();
  if (!admin) return fail(NOT_ADMIN);
  const parsed = patch.safeParse(input);
  const today = kstDay();
  if (!parsed.success || parsed.data.day > today || parsed.data.day < shiftDay(today, -89))
    return fail("최근 90일의 날짜와 원 단위 광고비를 확인해 주세요.");
  const { day, updates } = parsed.data;
  if (new Set(updates.map(item => item.creative)).size !== updates.length) return fail("소재가 중복됐어요.");
  const saved = await db.transaction(async tx => {
    // 처음 입력하는 날에도 두 관리자 중 한 사람의 수정이 조용히 사라지지 않게 한다.
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${"ad-cost:" + day}))`);
    const rows = await tx.select().from(adDailyCosts).where(eq(adDailyCosts.day, day));
    if (updates.some(item => (rows.find(r => r.creative === item.creative)?.amount ?? null) !== item.previous)) return false;
    for (const { creative, amount: value, previous } of updates) {
      if (value === previous) continue;
      if (value === null) {
        await tx.delete(adDailyCosts).where(and(eq(adDailyCosts.day, day), eq(adDailyCosts.creative, creative)));
      } else {
        await tx.insert(adDailyCosts).values({ creative, day, amount: value }).onConflictDoUpdate({
          target: [adDailyCosts.creative, adDailyCosts.day], set: { amount: value, updatedAt: new Date() },
        });
      }
      await logAdminAction(admin, "ad_cost", day + "/" + creative, "광고비 수정", JSON.stringify({ previous, amount: value }), tx);
    }
    return true;
  });
  if (!saved) return fail("다른 관리자가 먼저 수정했어요. 새로고침 후 다시 입력해 주세요.");
  revalidatePath("/admin/analytics/ads");
  return ok(undefined);
}
