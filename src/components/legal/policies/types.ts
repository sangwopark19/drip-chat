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
 * 2026-12 전면 개정의 시행일. 오픈 베타를 시작하기 전이라 공지 기간을 두지 않고 반영한 날부터 시행한다(2026-12-07 결정).
 * 그 대신 시행일 전에 가입한 회원에게는 부칙으로 시행일부터 30일 동안 수수료 없는 환불·정산 기회를 준다.
 * 다음 개정부터는 약관대로 시행일 7일 전(불리하거나 중요한 변경은 30일 전)에 공지한다.
 */
export const OVERHAUL_EFFECTIVE_DATE = "2026-12-07";
/** 시행일 전에 가입한 회원·제작자가 이번 개정에 동의하지 않을 때 쓸 수 있는 기간(시행일부터, 일) */
export const OVERHAUL_OPT_OUT_DAYS = 30;

/**
 * AI 이미지 표시 방법 문장(약관 '서비스의 제공', 캐릭터 제작 정책 '저작권과 초상권')의 시행일.
 * 회사가 하는 일을 더하는 변경(회원에게 불리하거나 중요한 변경이 아님)이라 약관대로 시행일 7일 전부터 공지사항에 올린다.
 * 공지를 올린 날 + 7일 이후여야 한다. 공지가 2026-12-14보다 늦어지면 이 날짜도 같이 뒤로 옮긴다.
 * 문서 전체 시행일(OVERHAUL_EFFECTIVE_DATE)은 옮기지 않고 부칙(addenda)에 이 문장만 따로 적는다.
 * 전체 시행일을 옮기면 부칙의 '시행일 전 가입·충전' 기준과 시행 전 안내가 함께 움직인다.
 */
export const AI_IMAGE_DISCLOSURE_EFFECTIVE_DATE = "2026-12-21";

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
