/**
 * 클로즈베타 제작자 1기 모집 안내 (/beta/creator).
 * 신청은 구글 폼(admin@areun.ai 소유)으로 받는다. 마감 시각이 지나면 수령 페이지가 신청 버튼 대신 마감 한 줄을 보여 준다.
 * 다음 기수를 열 때는 이 두 값을 바꾼다.
 */
export const BETA_RECRUIT_APPLY_URL =
  "https://docs.google.com/forms/d/e/1FAIpQLScwdrhxl2-_kPTrAavIVrVVY_fOfL0pht__XIQZOJnzIzBKug/viewform";

/** 늦게 본 사람까지 받는 마지막 시각: 2026-12-11(금) 23:59:59 한국 시간 */
export const BETA_RECRUIT_DEADLINE = new Date("2026-12-11T23:59:59.999+09:00");

/** 마감 날짜 표기 (예: 12월 11일(금)) */
export const BETA_RECRUIT_DEADLINE_LABEL = "12월 11일(금)";

export function isBetaRecruitOpen(now: Date) {
  return now.getTime() <= BETA_RECRUIT_DEADLINE.getTime();
}
