import type { RankingSort } from "@/lib/queries/characters";

/** 랭킹 기간 → 집계 시간(시간 단위). null은 누적 */
const PERIOD_HOURS: Record<string, number | null> = {
  realtime: 3,
  day: 24,
  week: 24 * 7,
  month: 24 * 30,
  all: null,
};

export const PERIOD_LABEL: Record<string, string> = {
  realtime: "실시간",
  day: "일간",
  week: "주간",
  month: "월간",
  all: "누적",
};

/** 표지에 순위를 표시할지와 서버 조회 기간을 같은 선택에서 결정한다. */
export function rankingSelection(params: Record<string, string>, defaultPeriod: string) {
  const period = Object.hasOwn(PERIOD_HOURS, params.period) ? params.period : defaultPeriod;
  const sort: RankingSort = params.sort === "likes" || params.sort === "new" ? params.sort : "chats";
  return { sort, ranked: sort !== "new", hours: PERIOD_HOURS[period] };
}
