"use client";

import { useEffect } from "react";
import { REFERRAL_COOKIE, REFERRAL_COOKIE_MAX_AGE } from "./referral-cookie";

/** 초대 링크로 들어온 코드를 쿠키에 남긴다. 가입 후 리워드 탭에서 코드가 미리 채워진다. */
export function SaveReferralCode({ code }: { code: string }) {
  useEffect(() => {
    const secure = window.location.protocol === "https:" ? "; secure" : "";
    document.cookie = `${REFERRAL_COOKIE}=${encodeURIComponent(code)}; path=/; max-age=${REFERRAL_COOKIE_MAX_AGE}; samesite=lax${secure}`;
  }, [code]);
  return null;
}
