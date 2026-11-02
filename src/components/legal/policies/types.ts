/** 정책 문서 데이터. 문단(string), 목록(string[]), 표({ head, rows }) 블록으로 구성한다. */
export type PolicyTable = { head: string[]; rows: string[][] };
export type PolicyBlock = string | string[] | PolicyTable;
export type PolicySection = { title: string; blocks: PolicyBlock[] };

export type Policy = {
  slug: string;
  title: string;
  /** 목록·메타 설명 */
  summary: string;
  /** article: 제N조 (제목), number: N. 제목 */
  numbering: "article" | "number";
  /** 첫머리 안내 문단 */
  intro?: string;
  sections: PolicySection[];
  /** 이 문서만 따로 정한 시행일(YYYY-MM-DD). 없으면 POLICY_EFFECTIVE_DATE */
  effectiveDate?: string;
};

/** 모든 정책의 시행일 (2026-11 정책안 v2.8·아른 이름 변경에 맞춰 8종을 함께 개정) */
export const POLICY_EFFECTIVE_DATE = "2026-11-20";

/** "2026년 11월 20일" (시간대와 무관하게 문자열에서 바로 만든다) */
export function effectiveDateLabel(date = POLICY_EFFECTIVE_DATE) {
  const [y, m, d] = date.split("-").map(Number);
  return `${y}년 ${m}월 ${d}일`;
}
