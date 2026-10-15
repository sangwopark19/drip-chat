/** 초대 링크(/invite/<코드>)로 들어온 사용자의 초대 코드. 가입 후 리워드 탭에 미리 채운다. */
export const REFERRAL_COOKIE = "drip_ref";
/** 쿠키 유지 기간(초): 7일 */
export const REFERRAL_COOKIE_MAX_AGE = 7 * 24 * 60 * 60;
/** 초대 코드 형식 (대문자·숫자) */
export const REFERRAL_CODE_PATTERN = /^[A-Z0-9]{4,16}$/;
/** 추천인 코드를 입력할 수 있는 가입 후 기간(일) */
export const REFERRAL_ENTRY_DAYS = 7;
