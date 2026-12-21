import "server-only";
import { and, eq, inArray, sql } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import { adCostSyncs, adDailyCosts, adminActions } from "@/db/schema";
import { kstDay, shiftDay } from "@/lib/points";
import { creativeKeys } from "./creatives";
import { channels, channelOf, maxSpend, type Channel, type Issue, type Spend, type SyncState, type Via } from "./spend";

const batch = z.array(z.strictObject({
  day: z.iso.date(), creative: z.enum(creativeKeys), amount: z.int().min(0).max(maxSpend),
})).min(1).max(90 * creativeKeys.length);

export function validSpend(channel: Channel, input: unknown, now: Date, limit = 90) {
  const parsed = batch.safeParse(input);
  if (!parsed.success) return null;
  const today = kstDay(now), from = shiftDay(today, 1 - limit);
  const rows = parsed.data;
  if (rows.some(r => channelOf(r.creative) !== channel || r.day < from || r.day > today) ||
    new Set(rows.map(r => r.day + "/" + r.creative)).size !== rows.length) return null;
  return rows;
}

export async function syncStates(now = new Date()): Promise<SyncState[]> {
  // 인증 해시는 클라이언트로 보내지 않는다.
  const states = await db.select().from(adCostSyncs);
  return channels.map(channel => {
    const row = states.find(item => item.channel === channel);
    const connected = channel === "youtube" ? !!row?.scriptKeyHash :
      !!(process.env.AD_SPEND_ACCOUNTS && (channel === "meta" ? process.env.AD_SPEND_META_TOKEN : process.env.AD_SPEND_TIKTOK_TOKEN));
    return {
      channel, connected, through: row?.through ?? null, via: (row?.via ?? null) as Via | null,
      last: row?.succeededAt?.toISOString() ?? null, issue: (row?.issue ?? null) as Issue | null,
      stale: !!row?.succeededAt && now.getTime() - row.succeededAt.getTime() > 36 * 3600_000,
    };
  });
}

type Report = { rows: Spend[] } | { issue: Issue };
export async function saveReport(channel: Channel, via: Via, report: Report, at = new Date(),
  adminId?: string, scriptKeyHash?: string) {
  const rows = "rows" in report ? validSpend(channel, report.rows, at, via === "report" ? 90 : 8) : [];
  if (!rows) throw Error("invalid_spend");
  const days = [...new Set(rows.map(r => r.day))].sort();
  return db.transaction(async tx => {
    await tx.insert(adCostSyncs).values({ channel }).onConflictDoNothing();
    const [state] = await tx.select().from(adCostSyncs).where(eq(adCostSyncs.channel, channel)).for("update");
    if (via === "script" && (!scriptKeyHash || state.scriptKeyHash !== scriptKeyHash)) throw Error("revoked");
    if (state.attemptedAt && state.attemptedAt > at) return 0;
    const updated = "issue" in report ? { issue: report.issue } :
      { succeededAt: at, through: days.at(-1), via, issue: null };
    let count = 0;
    // 관리자 수정과 같은 날짜 잠금. 재시도·같은 시각의 다른 보고서를 누적하지 않는다.
    for (const day of days) {
      await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${"ad-cost:" + day}))`);
      const items = rows.filter(r => r.day === day);
      const current = await tx.select().from(adDailyCosts).where(and(eq(adDailyCosts.day, day),
        inArray(adDailyCosts.creative, items.map(r => r.creative))));
      for (const item of items) {
        const before = current.find(c => c.creative === item.creative);
        if (before?.reportedAt && before.reportedAt > at) continue;
        const fields = { reportedVia: via, reportedAmount: item.amount, reportedAt: at };
        await tx.insert(adDailyCosts).values({ ...item, ...fields }).onConflictDoUpdate({
          target: [adDailyCosts.creative, adDailyCosts.day],
          set: { ...fields, amount: before?.fixed ? before.amount : item.amount, updatedAt: at },
        });
        count++;
      }
    }
    await tx.update(adCostSyncs).set({ ...updated, attemptedAt: at }).where(eq(adCostSyncs.channel, channel));
    if (adminId) {
      await tx.insert(adminActions).values({ adminId, targetType: "ad_report", targetId: channel, action: "소재별 지출 보고서",
        note: JSON.stringify({ via, count, from: days[0], through: days.at(-1), issue: updated.issue }) });
    }
    return count;
  });
}
