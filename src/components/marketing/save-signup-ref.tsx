"use client";

import { useEffect } from "react";
import { getCookieConsent } from "@/components/legal/cookie-consent";
import { CONSENT_CHANGE_EVENT } from "@/lib/analytics/shared";
import { cleanSignupRef, SIGNUP_REF_COOKIE, SIGNUP_REF_MAX_AGE, SIGNUP_REF_PARAM } from "@/lib/signup-ref";

function writeCookie(value: string, maxAge: number) {
  const secure = window.location.protocol === "https:" ? "; secure" : "";
  document.cookie = `${SIGNUP_REF_COOKIE}=${value}; path=/; max-age=${maxAge}; samesite=lax${secure}`;
}

/**
 * 마케팅 링크(?ref=<코드>)로 들어온 첫 화면의 유입 코드를 쿠키에 남긴다. 가입할 때 서버가 계정에 옮긴다(lib/auth.ts).
 * 홍보 효과 측정용이라 쿠키 동의가 '모두 허용'일 때만 남기고(쿠키 정책의 분석 항목), '필수만 허용'으로 바꾸면 지운다.
 * 들어온 뒤에 동의하면 그때 남긴다(코드는 이 화면이 떠 있는 동안 메모리에만 있다).
 */
export function SaveSignupRef() {
  useEffect(() => {
    const code = cleanSignupRef(new URLSearchParams(window.location.search).get(SIGNUP_REF_PARAM));
    const apply = () => {
      const consent = getCookieConsent();
      if (consent === "all" && code) writeCookie(code, SIGNUP_REF_MAX_AGE);
      if (consent === "essential") writeCookie("", 0);
    };
    apply();
    window.addEventListener(CONSENT_CHANGE_EVENT, apply);
    return () => window.removeEventListener(CONSENT_CHANGE_EVENT, apply);
  }, []);
  return null;
}
