"use server";

import { randomBytes } from "node:crypto";
import { and, eq, sql } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { db } from "@/db";
import { adDailyCosts, adCostSyncs } from "@/db/schema";
import { currentAdmin, logAdminAction, NOT_ADMIN } from "@/lib/actions/admin-guard";
import { fail, ok } from "@/lib/actions/result";
import { accounts, metaPositions, syncApi } from "@/lib/ads/spend-api";
import { channels, issues, maxSpend } from "@/lib/ads/spend";
import { saveReport, validSpend } from "@/lib/ads/spend-store";
import { digest, googleScript } from "@/lib/ads/google-script";
import { CREATIVES } from "@/lib/ads/creatives";
import { kstDay, shiftDay } from "@/lib/points";

function refreshReports() {
  revalidatePath("/admin/analytics/ads");
  revalidatePath("/admin/analytics/ads/members");
}

const amount = z.int().min(0).max(maxSpend).nullable();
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
      const original = rows.find(row => row.creative === creative)?.reportedAmount;
      if (value === null && original != null) {
        await tx.update(adDailyCosts).set({ amount: original, fixed: false })
          .where(and(eq(adDailyCosts.day, day), eq(adDailyCosts.creative, creative)));
      } else if (value === null) {
        await tx.delete(adDailyCosts).where(and(eq(adDailyCosts.day, day), eq(adDailyCosts.creative, creative)));
      } else {
        await tx.insert(adDailyCosts).values({ creative, day, amount: value, fixed: true }).onConflictDoUpdate({
          target: [adDailyCosts.creative, adDailyCosts.day], set: { amount: value, fixed: true, updatedAt: new Date() },
        });
      }
      await logAdminAction(admin, "ad_cost", day + "/" + creative, "광고비 수정", JSON.stringify({ previous, amount: value }), tx);
    }
    return true;
  });
  if (!saved) return fail("광고비가 먼저 갱신됐어요. 새로고침 후 다시 입력해 주세요.");
  refreshReports();
  return ok(undefined);
}

/** 보고서에서 확인한 소재·일별 합계만 받는다. API 미연결 시에도 같은 검증과 저장을 거친다. */
export async function importAdReport(channel: unknown, text: unknown) {
  const admin = await currentAdmin();
  if (!admin) return fail(NOT_ADMIN);
  const parsed = z.enum(channels).safeParse(channel);
  if (!parsed.success || typeof text !== "string" || text.length > 15000) return fail("매체와 입력 범위를 확인하세요.");
  const at = new Date();
  const rows = validSpend(parsed.data, text.trim().split(/\r?\n/).map(line => {
    const fields = line.trim().split(/[,\t]/).map(s => s.trim());
    if (fields.length !== 3 || !/^\d{1,11}$/.test(fields[2])) return null;
    return { day: fields[0], creative: fields[1], amount: Number(fields[2]) };
  }), at);
  if (!rows) return fail("최근 90일의 날짜, 해당 매체의 소재 키, 정수 금액을 확인하세요. 같은 날짜와 소재는 한 번만 입력하세요.");
  const count = await saveReport(parsed.data, "report", { rows }, at, admin.id);
  refreshReports();
  return ok(count);
}

export async function refreshAdApis() {
  const admin = await currentAdmin();
  if (!admin) return fail(NOT_ADMIN);
  const results = await Promise.all((["meta", "tiktok"] as const).map(async channel => {
    const status = await syncApi(channel);
    return status === "unconfigured" ? "미연결" : status === "ok" ? "완료" : issues[status];
  }));
  refreshReports();
  return ok("메타 " + results[0] + " · 틱톡 " + results[1]);
}

export async function manageGoogleScript(mode: "issue" | "revoke") {
  const admin = await currentAdmin();
  if (!admin) return fail(NOT_ADMIN);
  if (mode !== "issue" && mode !== "revoke") return fail("작업을 확인하세요.");
  const customer = accounts()?.youtube;
  if (!customer && mode === "issue") return fail("유튜브 광고 계정 설정을 확인하세요.");
  const key = mode === "issue" ? randomBytes(32).toString("hex") : null;
  const scriptKeyHash = key ? digest(key) : null;
  await db.transaction(async tx => {
    await tx.insert(adCostSyncs).values({ channel: "youtube", scriptKeyHash })
      .onConflictDoUpdate({ target: adCostSyncs.channel, set: { scriptKeyHash } });
    await logAdminAction(admin, "ad_script", "youtube", key ? "광고비 전송 키 발급" : "광고비 전송 키 폐기", "", tx);
  });
  refreshReports();
  return ok(key && customer ? googleScript(customer, key) : "");
}

export async function readMetaPositions(from: string, to: string) {
  if (!await currentAdmin()) return fail(NOT_ADMIN);
  const today = kstDay();
  if (!z.iso.date().safeParse(from).success || !z.iso.date().safeParse(to).success ||
      to > today || from > to || from < shiftDay(today, -89)) return fail("최근 90일 안에서 기간을 선택해 주세요.");
  const config = accounts(), token = process.env.AD_SPEND_META_TOKEN;
  if (!config || !token) return fail("메타 광고 계정 연결이 필요해요.");
  try {
    const rows = await metaPositions(config, token, from, to);
    if (!rows.length) return fail("해당 기간에 인스타그램 릴스 지출 행이 없어요.");
    return ok({ rows, at: new Date().toISOString() });
  } catch {
    return fail("메타 노출 위치를 확인하지 못했어요. 잠시 후 다시 시도해 주세요.");
  }
}
