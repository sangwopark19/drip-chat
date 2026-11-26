"use client";

import { useEffect } from "react";
import { cleanSignupRef, SIGNUP_REF_COOKIE, SIGNUP_REF_MAX_AGE, SIGNUP_REF_PARAM } from "@/lib/signup-ref";

/**
 * 마케팅 링크(?ref=<코드>)로 들어온 첫 화면의 유입 코드를 쿠키에 남긴다. 가입할 때 서버가 계정에 옮긴다(lib/auth.ts).
 * 초대 코드 쿠키(drip_ref)처럼 쿠키 동의와 관계없이 남긴다(2026-11-26 결정). 방문자를 구분하는 값이 아니라 링크의 코드뿐이다.
 */
export function SaveSignupRef() {
  useEffect(() => {
    const code = cleanSignupRef(new URLSearchParams(window.location.search).get(SIGNUP_REF_PARAM));
    if (!code) return;
    const secure = window.location.protocol === "https:" ? "; secure" : "";
    document.cookie = `${SIGNUP_REF_COOKIE}=${code}; path=/; max-age=${SIGNUP_REF_MAX_AGE}; samesite=lax${secure}`;
  }, []);
  return null;
}
