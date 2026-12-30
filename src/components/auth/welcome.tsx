"use client";

import { useEffect } from "react";
import { toast } from "sonner";
import { POINT_NAME } from "@/lib/config";

const KEY = "areun.welcome.v1";

/** 가입을 마친 순간 받은 크라운을 적어 둔다. 간편 가입은 화면을 통째로 옮기므로 다음 화면에서 알린다. */
export function rememberWelcome(bonus: number) {
  try { sessionStorage.setItem(KEY, String(bonus)); } catch { /* 저장할 수 없으면 알림만 생략한다. */ }
}

/** 가입 뒤 처음 열린 화면(홈이나 하던 대화)에서 한 번만 알린다. 대화를 옮기는 중간 화면은 건너뛴다. */
export function WelcomeToast() {
  useEffect(() => {
    if (window.location.pathname === "/chat/guest") return;
    let saved: string | null = null;
    try {
      saved = sessionStorage.getItem(KEY);
      sessionStorage.removeItem(KEY);
    } catch { return; }
    if (saved === null) return;
    const bonus = Number(saved);
    toast.success(bonus > 0 ? `가입을 환영해요! ${bonus.toLocaleString("ko-KR")}${POINT_NAME}을 받았어요.` : "가입을 환영해요!",
      // 대화방에서는 마지막 답변을 덮지 않게 머리줄 아래에 띄운다. 다른 화면에서는 하단 메뉴 바로 위다.
      window.location.pathname.startsWith("/chat/") ? { position: "top-center" } : undefined);
  }, []);
  return null;
}
