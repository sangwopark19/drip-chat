import { PAIRING_FILTER_OPTIONS } from "@/lib/pairing";
import type { CharacterSort, RankingSort } from "@/lib/queries/characters";

/** 랭킹 기간. hours는 집계 시간(null은 누적), span은 기준 한 줄에 쓰는 말이다 */
const PERIODS = {
  week: { label: "이번 주", span: "최근 7일", hours: 24 * 7 },
  realtime: { label: "실시간", span: "최근 3시간", hours: 3 },
  day: { label: "오늘", span: "최근 24시간", hours: 24 },
  month: { label: "이번 달", span: "최근 30일", hours: 24 * 30 },
  all: { label: "전체 기간", span: "누적", hours: null },
} as const;

/** 기간 고르기. 첫 값(이번 주)이 모든 랭킹의 기본이다 */
export const PERIOD_OPTIONS = Object.entries(PERIODS).map(([value, { label }]) => ({ value, label }));

export const SORT_OPTIONS = [
  { value: "chats", label: "대화순" },
  { value: "likes", label: "좋아요순" },
  { value: "new", label: "최신순" },
];

/** 관계 고르기. 닫힌 칩에 '전체'만 보이면 무엇의 전체인지 알 수 없어 첫 값의 이름만 바꾼다 */
export const PAIRING_PICKS = PAIRING_FILTER_OPTIONS.map(({ value, label }) => ({ value, label: value === "all" ? "모든 관계" : label }));

/** 순위가 아닌 목록(로맨스·온리·카테고리·태그·성인)의 정렬. 누적 값으로 줄 세운다 */
export const LIST_SORT_OPTIONS = [
  { value: "popular", label: "대화순" },
  { value: "likes", label: "좋아요순" },
  { value: "new", label: "최신순" },
];

export function listSort(value: unknown): CharacterSort {
  return value === "likes" || value === "new" ? value : "popular";
}

/** 표지에 순위를 표시할지, 서버 조회 기간, 화면에 쓰는 순위 기준을 같은 선택에서 정한다. */
export function rankingSelection(params: Record<string, string>) {
  const period = PERIODS[(Object.hasOwn(PERIODS, params.period) ? params.period : "week") as keyof typeof PERIODS];
  const sort: RankingSort = params.sort === "likes" || params.sort === "new" ? params.sort : "chats";
  const ranked = sort !== "new";
  return { sort, ranked, hours: period.hours, basis: ranked ? `${period.span} ${sort === "likes" ? "좋아요순" : "대화순"}` : "최근 공개순" };
}
