/** 정책 문서 데이터. 문단(string), 목록(string[]), 표({ head, rows }) 블록으로 구성한다. */
export type PolicyTable = { head: string[]; rows: string[][] };
export type PolicyBlock = string | string[] | PolicyTable;
export type PolicySection = { title: string; blocks: PolicyBlock[] };

/**
 * 사이트가 성인 콘텐츠를 숨기는 동안(관리자 설정 adultContentVisible 끔) 바꿔 보여 줄 문구. 카드사 심사처럼 성인 서비스가
 * 없어 보여야 할 때 쓰고, 다시 노출하면 원래 문구로 돌아온다(policyView).
 * - sections: 이 제목의 조항을 바꾼다. null이면 조항을 뺀다.
 * - text: 문단·목록 항목·표 칸이 이 글과 똑같으면 바꾼다. null이면 그 문단·항목·표 행을 뺀다.
 */
export type PolicyAdultHidden = {
  sections?: Record<string, PolicySection | null>;
  text?: Record<string, string | null>;
};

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
  /** 성인 콘텐츠를 숨기는 동안의 문구 (PolicyAdultHidden) */
  adultHidden?: PolicyAdultHidden;
};

/** 모든 정책의 시행일 (2026-11 정책안 v2.8·아른 이름 변경에 맞춰 8종을 함께 개정) */
export const POLICY_EFFECTIVE_DATE = "2026-11-03";

/** "2026년 11월 3일" (시간대와 무관하게 문자열에서 바로 만든다) */
export function effectiveDateLabel(date = POLICY_EFFECTIVE_DATE) {
  const [y, m, d] = date.split("-").map(Number);
  return `${y}년 ${m}월 ${d}일`;
}
