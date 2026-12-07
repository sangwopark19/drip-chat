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
  /** 부칙에 시행일 문장 다음으로 붙는 문장(먼저 시행하는 조항, 경과 규정) */
  addenda?: string[];
};

/** 모든 정책의 시행일 (2026-11 정책안 v2.8·아른 이름 변경에 맞춰 8종을 함께 개정) */
export const POLICY_EFFECTIVE_DATE = "2026-11-03";

/**
 * 2026-12 전면 개정의 시행일. 회원에게 불리하거나 중요한 변경(유료 크라운 유효기간의 시작일, 금지 행위 추가 등)이 들어 있어
 * 공지한 날부터 30일 뒤로 잡는다. 공지가 늦어지면 이 값만 뒤로 옮긴다.
 */
export const OVERHAUL_EFFECTIVE_DATE = "2027-01-15";
/** 전면 개정보다 먼저 시행하는 문장(출력량·크라운 사전 공지, 심사 기준 변경 30일 전 공지)의 시행일 */
export const EARLY_EFFECTIVE_DATE = "2026-12-14";

/** "2026년 11월 3일" (시간대와 무관하게 문자열에서 바로 만든다) */
export function effectiveDateLabel(date = POLICY_EFFECTIVE_DATE) {
  const [y, m, d] = date.split("-").map(Number);
  return `${y}년 ${m}월 ${d}일`;
}

/** 이용 제한·게시물 조치에 이의를 신청할 수 있는 기간(통지받은 날부터, 일). 약관·커뮤니티 가이드라인·캐릭터 제작 정책이 함께 쓴다 */
export const APPEAL_DAYS = 30;
/** 회사가 이의신청 검토 결과를 알리는 기한(접수한 날부터, 일) */
export const APPEAL_REPLY_DAYS = 15;

/** 서비스를 종료할 때 미리 알리는 기간과, 종료 뒤 환불 신청을 받는 최소 기간 (일) */
export const SERVICE_END_NOTICE_DAYS = 30;
export const SERVICE_END_REFUND_DAYS = 30;
