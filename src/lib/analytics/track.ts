/**
 * 이름 있는 행동을 방문 분석에 남긴다 (가입·결제 시작 등). 쿠키 동의 '모두 허용'일 때만 보내고, 그 밖에는 버린다.
 * 수집기(lib/analytics/tracker.ts)가 아직 켜지기 전이면 잠시 쌓아 두었다가 켜질 때 보낸다.
 * 이름은 소문자·숫자·밑줄, 속성 값은 짧은 글자·숫자만 넣는다(이메일·입력 내용은 넣지 않는다).
 */
export function trackEvent(name: string, props?: Record<string, string | number | boolean>) {
  if (typeof window === "undefined") return;
  if (window.__dripAnalytics) window.__dripAnalytics.track(name, props);
  else (window.__dripAnalyticsQueue ??= []).push([name, props]);
}
