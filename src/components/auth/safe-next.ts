/**
 * 로그인 후 돌아갈 경로. 오픈 리다이렉트를 막기 위해 같은 사이트의 절대 경로만 허용한다.
 * ("/" 로 시작하고 "//", "/\" 로 시작하지 않으며, 로그인·가입 화면 자신은 제외)
 */
export function safeNext(value: string | string[] | undefined | null): string {
  const raw = Array.isArray(value) ? value[0] : value;
  if (!raw || !raw.startsWith("/") || raw.startsWith("//") || raw.startsWith("/\\")) return "/";
  if (/^\/(login|signup)(\/|\?|#|$)/.test(raw)) return "/";
  return raw;
}

/** 다른 인증 화면으로 이동할 때 next를 유지한다. */
export function withNext(path: "/login" | "/signup", next: string) {
  return next === "/" ? path : `${path}?next=${encodeURIComponent(next)}`;
}
