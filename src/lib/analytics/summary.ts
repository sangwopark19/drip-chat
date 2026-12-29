import { kstDay, shiftDay } from "@/lib/kst-day";
import { STEPS } from "@/lib/weekly-steps";

/* 한눈에 보기의 기간 계산 (순수 함수). 조회는 lib/queries/analytics-summary.ts. */

export const SUMMARY_PERIODS = ["1", "yesterday", "7", "30", "all"] as const;
export type SummaryPeriod = (typeof SUMMARY_PERIODS)[number];
export const SUMMARY_LABEL: Record<SummaryPeriod, string> = {
  "1": "오늘", yesterday: "어제", "7": "최근 7일", "30": "최근 30일", all: "누적",
};
/** 견줄 기간. 오늘이 들어 있으면 이전 기간도 지금과 같은 시각에서 끊는다. */
export const COMPARE_LABEL: Record<Exclude<SummaryPeriod, "all">, string> = {
  "1": "어제 이 시각", yesterday: "그 전날", "7": "직전 7일", "30": "직전 30일",
};

/** 이날부터 방문 분석이 기본으로 켜졌다. 그 전에는 쿠키를 모두 허용한 방문만 남아 실제보다 적다. */
export const VISITS_SINCE = "2026-12-11";
export const TRIAL_SINCE = STEPS.find(step => step.key === "send")!.since;

/** start가 null이면 처음부터. days는 견줄 기간의 길이다. */
export function summaryRange(period: SummaryPeriod, now = new Date()) {
  const today = kstDay(now);
  const end = period === "yesterday" ? shiftDay(today, -1) : today;
  const days = period === "all" ? null : period === "yesterday" ? 1 : Number(period);
  const start = days ? shiftDay(end, 1 - days) : null;
  return { start, end, days, previous: start && days ? shiftDay(start, -days) : null };
}
