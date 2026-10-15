"use client";

import { useEffect } from "react";
import { authClient } from "@/lib/auth-client";

const KEY = "drip.session-refreshed-at";
const INTERVAL = 12 * 60 * 60 * 1000;

/**
 * 로그인 세션 연장. 서버 컴포넌트는 세션 쿠키를 갱신할 수 없어서,
 * 브라우저에서 하루 두 번까지 Better Auth의 get-session(Route Handler)을 불러 만료일을 늘린다.
 */
export function SessionKeepAlive() {
  useEffect(() => {
    let last = 0;
    try {
      last = Number(window.localStorage.getItem(KEY) ?? 0);
    } catch {
      // 저장소를 못 쓰면 매 방문마다 한 번 연장한다.
    }
    if (Date.now() - last < INTERVAL) return;
    void authClient.getSession().then(() => {
      try {
        window.localStorage.setItem(KEY, String(Date.now()));
      } catch {
        // 무시
      }
    });
  }, []);
  return null;
}
