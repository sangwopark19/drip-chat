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
 * 다음 개정부터는 약관대로 시행일 7일 전(불리하거나 중요한 변경은 30일 전)에 공지한다.
 */
export const OVERHAUL_EFFECTIVE_DATE = "2026-12-07";

/**
 * 메시지 1회 고정가(2026-12-22)로 없어진 답변 뒤 차감 문장을 이용약관에서 지우는 시행일. 2026-12-22 공지에 지울 문장·이유·시행일을 적었다.
 * 이 개정은 시행일 당일에 운영에 반영한다. 그 전에 반영하면 아직 적용 중인 2026-12-07 시행본을 볼 곳이 없어진다.
 */
export const FLAT_PRICE_TERMS_DATE = "2026-12-30";

/**
 * 성인 인증을 마치면 '성인작 보기'가 함께 켜지게 바꾸면서, 이용약관과 청소년 보호 정책의 "직접 '성인작 보기'를 켠" 문장을 고치는 시행일.
 * 공지(scripts/ops/2027-01-adult-view-notice.sql)를 올린 날부터 7일 이상 뒤여야 한다. 공지 날짜가 정해지면 이 값과 previous/terms-*.ts 파일 이름을 그 날짜로 맞춘다.
 * 이 개정은 시행일 당일에 운영에 반영한다. 그 전에 반영하면 아직 적용 중인 2026-12-30 이용약관을 볼 곳이 없어진다.
 */
export const ADULT_VIEW_EFFECTIVE_DATE = "2027-01-12";

/** 외부 홍보 개정안의 예정일. 배포 전에 공지와 제작자 개별 통지를 모두 마친 날부터 60일 이상인지 확인한다. */
export const PROMOTION_EFFECTIVE_DATE = "2027-02-15";

/**
 * 광고 효과 측정(Meta 픽셀·Google 태그) 개정의 시행일. 개인정보처리방침과 쿠키 정책이 함께 쓴다.
 * 공지 기간을 두지 않고 운영에 반영한 날부터 시행한다(2026-12-21 결정). 운영 반영이 늦어지면 이 값을 반영일로 맞춘다(이 값만 바꾸면 된다).
 * 개정 전 문서는 previous/*-2026-12-11.ts다.
 * 광고 환경 변수(NEXT_PUBLIC_META_PIXEL_ID 등)는 이 개정을 운영에 반영한 뒤에 넣는다(docs/DEPLOYMENT.md '광고 효과 측정 개정').
 */
export const AD_MEASUREMENT_EFFECTIVE_DATE = "2026-12-21";

/**
 * 새해 운세 개정의 시행일. 개인정보처리방침, 쿠키 정책, 마케팅 정보 수신 동의가 함께 쓴다.
 * 대표가 2026-12-23에 12월 28일 시행으로 정했다. 23일에 공지해도 5일 전이라 방침에 적힌 7일보다 짧다. 그래서 정해지는 대로 바로 공지하고 운영에 반영한다.
 * 공지나 반영이 12월 28일보다 늦어지면 이 값을 그 뒤로 옮긴다(이 값만 바꾸면 된다).
 * 운세 설정(관리자 → 설정 → 아른 새해 운세)은 이 날짜 전에 켜지 않는다. 개정 전 문서는 previous/의 *-2026-12-21.ts와 marketing.ts다.
 */
export const FORTUNE_EFFECTIVE_DATE = "2026-12-28";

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
