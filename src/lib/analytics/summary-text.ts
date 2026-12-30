import { formatDateTime, num } from "@/components/admin/format";
import { SOURCES } from "@/lib/analytics/source";
import { COMPARE_LABEL, SUMMARY_LABEL, VISITS_SINCE } from "@/lib/analytics/summary";
import { MIN_RATE_BASE } from "@/lib/weekly-steps";
import type { Summary } from "@/lib/queries/analytics-summary";

/* 한눈에 보기의 숫자를 적는 법. 화면과 복사하는 보고 문장이 같은 표현을 쓴다. */

export const won = (n: number | null) => n === null ? "—" : num(n) + "원";
export const dotted = (day: string) => day.replaceAll("-", ".");

/** 분모가 작으면 한두 사람에 크게 흔들려 비율을 적지 않는다. */
export const share = (part: number, base: number) => base >= MIN_RATE_BASE ? (part * 100 / base).toFixed(1) + "%" : null;

/** 직전 7일보다 +13명 */
export function change(d: Summary, key: "visitors" | "signups" | "revenue") {
  const before = d.before?.[key];
  if (d.period === "all" || before === undefined || before === null) return null;
  const diff = (key === "revenue" ? d.money.revenue : d[key]) - before;
  const label = COMPARE_LABEL[d.period];
  return diff === 0 ? label + "과 같음" : `${label}보다 ${diff > 0 ? "+" : "−"}${num(Math.abs(diff))}${key === "revenue" ? "원" : "명"}`;
}

/** 방문은 있는데 받은 비용이 없는 틱톡 광고. 전체 광고비에 들어 있지 않다고 밝힌다. */
export const uncounted = (d: Summary) => d.sources.some(r => r.source === "tiktok_ad" && r.visitors > 0 && r.spend === null);

export function summaryText(d: Summary, now: Date) {
  const note = (value: string | null) => value ? ` (${value})` : "";
  const top = d.sources.filter(r => r.visitors > 0).slice(0, 3).map(r => `${SOURCES[r.source]} ${num(r.visitors)}명`);
  const { ads, money } = d;
  return [
    `아른 방문·가입 ${SUMMARY_LABEL[d.period]} (${d.from === d.end ? dotted(d.end) : `${dotted(d.from)}~${dotted(d.end)}`})`,
    `- 방문자 ${num(d.visitors)}명${note(change(d, "visitors"))}`,
    `- 가입 ${num(d.signups)}명${note(change(d, "signups"))}`,
    `- 매출 ${won(money.revenue)}${note(change(d, "revenue"))}, 결제 회원 ${num(money.buyers)}명`,
    ads.spend === null ? "- 광고비 기록 없음" : `- 유튜브·메타 광고비 ${won(ads.spend)}${ads.incomplete ? " (일부 누락)" : ""}, 광고로 온 가입 ${num(ads.signups)}명${ads.cpa === null ? "" : `, 가입 1명당 ${won(ads.cpa)}`}`,
    ...(uncounted(d) ? ["- 틱톡 광고비는 아직 받지 못해 빠져 있음"] : []),
    ...(top.length ? [`- 들어온 곳 ${top.join(", ")}`] : []),
    ...(d.affiliate ? [`- 틱톡 제휴 앱에서 온 ${num(d.affiliate)}명은 방문자에서 뺌`] : []),
    ...(d.measured.visits ? [] : [`- ${dotted(VISITS_SINCE)} 전 방문자는 일부만 기록됨`]),
    `${formatDateTime(now)} 기준`,
  ].join("\n");
}
