import "server-only";
import { eq, gte, sum } from "drizzle-orm";
import { connection } from "next/server";
import { db } from "@/db";
import { aiModels, talkOpinions } from "@/db/schema";
import { kstDay, shiftDay } from "@/lib/points";
import { adAcquisition } from "@/lib/queries/ad-acquisition";
import type { FeedbackPeriod } from "@/lib/queries/admin";
import { creativeCounts } from "@/lib/queries/creative-funnel";
import { readerDays } from "@/lib/reader-daily";
import { adGoals, sumMetric } from "@/lib/reader-metrics";
import { getSetting } from "@/lib/settings";
import { shareReport } from "./share-report";

/** 재방문 비율을 보는 기간. 하루 가입이 적어 한 주로는 한두 명에 크게 흔들린다. */
export const RETURN_DAYS = 14;
/** 광고 지표를 보는 기간 */
export const AD_DAYS = 28;

const adCounts = shareReport((since: string) => creativeCounts(new Date(since)));

/** 광고 재개 판단과 날짜별 재방문 (관리자 전용) */
export async function returnReport(now = new Date()) {
  await connection();
  const today = kstDay(now);
  const from = shiftDay(today, -AD_DAYS);
  const [days, creatives, { report }, mailEnabled] = await Promise.all([
    readerDays(AD_DAYS * 2, now),
    adCounts(new Date(`${from}T00:00:00+09:00`).toISOString()),
    // 오늘 광고비는 내일 아침에 들어오므로 어제까지 본다.
    adAcquisition(from, shiftDay(today, -1)),
    getSetting("returnMailEnabled"),
  ]);
  const cohorts = days.filter(d => d.signups !== undefined).slice(0, RETURN_DAYS);
  const spent = days.filter(d => d.spent !== undefined);
  const recent = spent.slice(0, RETURN_DAYS), before = spent.slice(RETURN_DAYS, RETURN_DAYS * 2);
  const entries = creatives.reduce((n, c) => n + c.entries, 0);
  const started = creatives.reduce((n, c) => n + c.started, 0);
  return {
    days, cohorts, recent, mailEnabled,
    goals: adGoals({
      signups: sumMetric(cohorts, "signups"), returned: sumMetric(cohorts, "returned"),
      adVisitors: entries, adStarted: started,
      adSignups: report.total.signups, adSpend: report.total.spend, costComplete: !report.total.incomplete,
      spent: {
        recent: sumMetric(recent, "spent"), recentNext: sumMetric(recent, "spent_next"),
        before: sumMetric(before, "spent"), beforeNext: sumMetric(before, "spent_next"),
      },
    }),
  };
}

/** 모델별 대화 의견. 사유는 많이 고른 순서로 준다. */
export async function talkOpinionReport(period: FeedbackPeriod) {
  await connection();
  const rows = await db.select({ modelId: talkOpinions.modelId, name: aiModels.name, answer: talkOpinions.answer, total: sum(talkOpinions.total).mapWith(Number) })
    .from(talkOpinions).leftJoin(aiModels, eq(aiModels.id, talkOpinions.modelId))
    .where(period === "all" ? undefined : gte(talkOpinions.day, shiftDay(kstDay(), 1 - Number(period))))
    .groupBy(talkOpinions.modelId, aiModels.name, talkOpinions.answer);
  return [...Map.groupBy(rows, row => row.modelId)].map(([modelId, answers]) => {
    const total = (answer: string) => answers.find(a => a.answer === answer)?.total ?? 0;
    return {
      modelId, name: answers[0].name ?? (modelId || "모델 기록 없음"), good: total("good"), bad: total("bad"),
      reasons: answers.filter(a => a.answer.startsWith("bad:")).map(a => ({ reason: a.answer.slice(4), count: a.total })).sort((a, b) => b.count - a.count),
    };
  }).sort((a, b) => b.good + b.bad - a.good - a.bad);
}
