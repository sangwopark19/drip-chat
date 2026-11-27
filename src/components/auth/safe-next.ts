/**
 * 로그인 후 돌아갈 경로. 오픈 리다이렉트를 막기 위해 같은 사이트의 절대 경로만 허용한다.
 * ("/" 로 시작하고 "//", "/\" 로 시작하지 않으며, 로그인·가입·비밀번호 재설정 화면 자신은 제외)
 */
export function safeNext(value: string | string[] | undefined | null): string {
  const raw = Array.isArray(value) ? value[0] : value;
  if (!raw || !raw.startsWith("/") || raw.startsWith("//") || raw.startsWith("/\\")) return "/";
  // 브라우저 URL 파서는 탭·개행을 지워 "/\t/evil.com"을 다른 사이트로 해석하므로 제어 문자는 거부한다.
  if (/[\u0000-\u001f\u007f\\]/.test(raw)) return "/";
  // 최종 확인: 같은 origin으로 해석되는 경로만 허용하고 경로·쿼리·해시만 돌려준다.
  let url: URL;
  try {
    url = new URL(raw, "https://drip.invalid");
  } catch {
    return "/";
  }
  if (url.origin !== "https://drip.invalid") return "/";
  const path = `${url.pathname}${url.search}${url.hash}`;
  if (/^\/(login|signup|forgot-password|reset-password|verify-email)(\/|\?|#|$)/.test(path)) return "/";
  return path;
}

/** 다른 인증 화면으로 이동할 때 next를 유지한다. */
export function withNext(path: "/login" | "/signup", next: string) {
  return next === "/" ? path : `${path}?next=${encodeURIComponent(next)}`;
}

export function verificationPath(next: string) {
  const destination = safeNext(next);
  return destination === "/" ? "/verify-email" : `/verify-email?next=${encodeURIComponent(destination)}`;
}
