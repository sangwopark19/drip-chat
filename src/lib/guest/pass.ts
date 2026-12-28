/**
 * 체험 대화를 다른 브라우저로 옮기는 표. 앱 안 브라우저의 가입 화면이 외부 브라우저 주소에 붙이고,
 * 도착한 브라우저에서는 proxy가 쿠키로 옮긴 뒤 주소에서 지운다. 발급과 확인은 store.ts가 한다.
 */
export const GUEST_PASS = "pass";
export const GUEST_PASS_COOKIE = "areun-guest-pass";
/** 표를 쓸 수 있는 시간(초). 주소가 남에게 전해져도 오래 쓰지 못하게 짧게 둔다. */
export const GUEST_PASS_TTL = 60 * 60;
/** 만료 시각(36진수 초).서명 */
export const GUEST_PASS_FORMAT = /^([0-9a-z]{6,8})\.([\w-]{43})$/;
