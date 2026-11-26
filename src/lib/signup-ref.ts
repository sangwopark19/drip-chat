/*
 * 유입 코드: 마케팅 링크(`?ref=<코드>`)로 들어온 방문자가 가입하면 그 코드를 계정에 한 번 남긴다(user.signupRef).
 * 친구 초대 코드(`/invite/<코드>`, components/store/referral-cookie.ts)와는 다른 값이다. 초대 코드는 사람을 가리키고 보상이 걸려 있지만,
 * 유입 코드는 어느 링크로 왔는지만 가리키고 날짜별 숫자로만 쓴다(lib/marketing-feed.ts).
 * 쿠키는 쿠키 동의가 '모두 허용'일 때만 남긴다(components/marketing/save-signup-ref.tsx).
 */

/** 가입 전까지 유입 코드를 들고 있는 쿠키 */
export const SIGNUP_REF_COOKIE = "areun_src";
/** 쿠키 유지 기간(초): 30일. 그 안에 다른 링크로 다시 들어오면 마지막 코드가 남는다 */
export const SIGNUP_REF_MAX_AGE = 30 * 24 * 60 * 60;
/** 주소에서 유입 코드를 읽는 쿼리 이름 */
export const SIGNUP_REF_PARAM = "ref";

const SIGNUP_REF_PATTERN = /^[a-z0-9](?:[a-z0-9-]{0,22}[a-z0-9])?$/;

/** 영문 소문자·숫자·하이픈 24자까지만 받는다. 그 밖의 값은 빈 글 */
export function cleanSignupRef(raw: unknown): string {
  if (typeof raw !== "string") return "";
  const value = raw.trim().toLowerCase();
  return SIGNUP_REF_PATTERN.test(value) ? value : "";
}

/** 요청의 Cookie 헤더에서 유입 코드를 읽는다 */
export function signupRefFromCookie(header: string | null | undefined): string {
  if (!header) return "";
  for (const part of header.split(";")) {
    const at = part.indexOf("=");
    if (at < 0 || part.slice(0, at).trim() !== SIGNUP_REF_COOKIE) continue;
    try {
      return cleanSignupRef(decodeURIComponent(part.slice(at + 1)));
    } catch {
      return "";
    }
  }
  return "";
}
