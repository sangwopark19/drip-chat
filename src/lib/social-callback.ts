import "server-only";
import { isSocialProvider } from "./social-auth-shared";

/** 인증 동작에는 관여하지 않는다. 제공자 리다이렉트와 세션 발급을 구별하고 고정된 분류만 돌려준다. */
export function callbackOutcome(request: Request, response: Response) {
  const url = new URL(request.url);
  const provider = /^\/api\/auth\/callback\/([^/]+)\/?$/.exec(url.pathname)?.[1];
  if (!isSocialProvider(provider)) return;
  const cookies = response.headers.getSetCookie?.() ?? [];
  const result = (outcome: "session" | "consent" | "denied" | "state" | "provider_error" | "server_error" | "other") =>
    ({ provider, outcome });
  if (response.status >= 500) return result("server_error");
  if (cookies.some(c => /^(?:__Secure-)?better-auth\.session_token=[^;]+;/.test(c))) return result("session");
  if (cookies.some(c => /^(?:__Secure-)?better-auth\.social_signup_[a-f0-9-]+=[^;]+;/.test(c))) return result("consent");
  const location = response.headers.get("location");
  if (!location) return result("other");
  let next: URL;
  try { next = new URL(location, url); } catch { return result("other"); }
  // Apple form_post가 같은 콜백으로 GET 이동할 때는 마지막 응답만 센다.
  if (request.method === "POST" && provider === "apple" && next.origin === url.origin && next.pathname === url.pathname) return;
  const error = next.searchParams.get("error")?.toLowerCase();
  if (error === "access_denied") return result("denied");
  if (error === "state_mismatch" || error === "state_not_found" || error === "state_invalid") return result("state");
  return result(error ? "provider_error" : "other");
}
