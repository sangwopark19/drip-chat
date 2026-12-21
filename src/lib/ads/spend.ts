import { CREATIVES, type Creative } from "./creatives";

export const channels = ["youtube", "meta", "tiktok"] as const;
export type Channel = typeof channels[number];
export const media = { youtube: "유튜브", meta: "메타", tiktok: "틱톡" };
export type Via = "script" | "api" | "report";
export const methods = { script: "Google Ads 스크립트", api: "매체 API", report: "광고 보고서" };
export const issues = {
  auth: "광고 계정 인증 필요",
  config: "계정 설정 확인 필요",
  format: "통화·시간대 또는 응답 확인 필요",
  unavailable: "보고서 조회 실패",
  empty: "해당 소재의 지출 행 없음",
};
export type Issue = keyof typeof issues;
export type SyncState = {
  channel: Channel; last: string | null; through: string | null; via: Via | null;
  issue: Issue | null; connected: boolean; stale: boolean;
};
export type Spend = { day: string; creative: Creative; amount: number };

export function channelOf(creative: Creative): Channel {
  const source = CREATIVES[creative].source;
  return source === "instagram" ? "meta" : source;
}

export const maxSpend = 99_999_999_999;
