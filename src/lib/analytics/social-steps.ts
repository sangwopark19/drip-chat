/** 광고 집계에는 정의된 이벤트 이름만 쓴다. 원본 URL·입력값·제공자 응답은 사용하지 않는다. */
export const SOCIAL_STEPS = {
  auth_safari_open: "Google Safari 열기 시도",
  auth_google_resume: "전환 후 Google 버튼 우선 표시",
  auth_google_redirect: "Google 인증 페이지 이동 시도",
  auth_kakao_browser_guide: "카카오 외부 브라우저 안내 선택",
  auth_kakao_chrome_open: "카카오 Chrome 열기 시도",
  auth_kakao_resume: "전환 후 카카오 버튼 우선 표시",
  auth_kakao_web: "카카오계정 웹 이동 시도",
  auth_kakao_talk: "카카오톡 실행 시도",
  auth_kakao_web_retry: "카카오톡에서 웹으로 재시도",
  auth_apple_browser_guide: "Apple 외부 브라우저 안내 선택",
  auth_apple_chrome_open: "Apple Chrome 열기 시도",
  auth_apple_safari_open: "Apple Safari 열기 시도",
  auth_apple_resume: "전환 후 Apple 버튼 우선 표시",
  auth_apple_start: "Apple 인증 요청",
  auth_apple_redirect: "Apple 인증 페이지 이동 시도",
  auth_social_request_error: "인증 요청·주소 확인 실패",
  auth_social_redirect_error: "웹 이동 실패·대기 초과",
  auth_kakao_talk_error: "카카오톡 실행 실패·대기 초과",
  auth_kakao_talk_timeout: "카카오톡 호출 뒤 화면 유지",
  auth_kakao_talk_rejected: "카카오톡 호출 오류",
  auth_social_return: "인증 전 화면으로 복귀",
  auth_social_cancel: "아른에서 인증 대기 취소",
  auth_social_complete: "동의 후 간편 가입 완료",
} as const;

export const SOCIAL_STEP_NAMES = Object.keys(SOCIAL_STEPS) as (keyof typeof SOCIAL_STEPS)[];

/** 페이지를 떠나거나 앱으로 전환하기 전에 확정된 동작까지 전송한다. */
export const AUTH_DEPARTURES = new Set([
  "auth_google_start", "auth_kakao_start", "auth_apple_start", "auth_chrome_open",
  "auth_kakao_chrome_open", "auth_apple_chrome_open",
  "auth_safari_open", "auth_apple_safari_open",
  // 이동 실패 직후 새로고침·브라우저 종료로 진단 단계가 사라지지 않게 함께 보낸다.
  "auth_social_error",
  "auth_google_redirect", "auth_kakao_web", "auth_kakao_talk", "auth_apple_redirect",
]);
