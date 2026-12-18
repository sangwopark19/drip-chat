"use client";

import { useEffect, useLayoutEffect, useState } from "react";
import { PAIRING_COOKIE, shouldAskPairing } from "@/lib/pairing";
import { createPairingBrowse } from "@/lib/pairing-browse";

const SHOWN_KEY = "drip.pairingPromptShown";
const PAUSE_MS = 1500;
// 페이지 이동 사이에는 메모리만 공유한다. 작품 ID나 스크롤 위치를 저장하거나 전송하지 않는다.
const browse = createPairingBrowse();
let shown = false;

function canPrompt() {
  if (shown) return false;
  // 홈이 캐시에 남은 사이 다른 탭이나 홈 필터에서 이미 선택했을 수 있다.
  try {
    const cookie = document.cookie.split(/;\s*/).find((item) => item.startsWith(`${PAIRING_COOKIE}=`));
    if (!shouldAskPairing(cookie?.split("=")[1], undefined)) return false;
    return sessionStorage.getItem(SHOWN_KEY) !== "1";
  } catch {
    return true;
  }
}

/** 접근 가능한 작품 상세가 실제로 열린 경우에만 센다. 상세에서는 창을 열지 않는다. */
export function PairingWorkView({ id }: { id: string }) {
  useEffect(() => {
    function record() {
      if (!document.hidden && canPrompt()) browse.viewWork(id);
    }
    if (!document.hidden) return record();
    document.addEventListener("visibilitychange", record, { once: true });
    return () => document.removeEventListener("visibilitychange", record);
  }, [id]);
  return null;
}

export function usePairingPrompt() {
  const [open, setOpen] = useState(false);

  useLayoutEffect(() => {
    if (!canPrompt()) return;
    const controller = new AbortController();
    const options = { signal: controller.signal, passive: true, capture: true };
    let timer: number | undefined;
    let interacted = false;

    function scheduleWhenIdle() {
      window.clearTimeout(timer);
      if (!browse.ready || document.hidden) return;
      timer = window.setTimeout(() => {
        if (document.hidden || location.pathname !== "/" || !canPrompt()) return;
        if (document.activeElement?.matches("input, textarea, select, [contenteditable=true]")) return;
        if (document.querySelector('[role="dialog"], [role="alertdialog"], [role="menu"], [role="listbox"]')) return;
        shown = true;
        try {
          sessionStorage.setItem(SHOWN_KEY, "1");
        } catch {
          // 저장소가 차단된 경우에도 현재 페이지 탐색 중에는 한 번만 연다.
        }
        controller.abort();
        setOpen(true);
      }, PAUSE_MS);
    }

    function interrupt() {
      interacted = true;
      window.clearTimeout(timer);
    }

    function scroll(event: Event) {
      // 뒤로 가기의 자동 스크롤 복원이나 초기 레이아웃 변화만으로는 세지 않는다.
      if (!interacted || document.hidden) return;
      const target = event.target;
      if (target === document) {
        browse.scroll(document, window.scrollY, window.innerHeight);
      } else if (target instanceof HTMLElement && target.closest("[data-home-works]")) {
        browse.scroll(target, target.scrollLeft, target.clientWidth);
      } else {
        return;
      }
      scheduleWhenIdle();
    }

    document.addEventListener("pointerdown", interrupt, options);
    document.addEventListener("keydown", interrupt, options);
    // 스크롤 없이 터치·키 입력을 마치거나 검색창을 벗어난 경우에도 다시 기다린다.
    document.addEventListener("pointerup", scheduleWhenIdle, options);
    document.addEventListener("pointercancel", scheduleWhenIdle, options);
    document.addEventListener("keyup", scheduleWhenIdle, options);
    document.addEventListener("focusout", scheduleWhenIdle, options);
    document.addEventListener("wheel", () => {
      interacted = true;
      scheduleWhenIdle();
    }, options);
    document.addEventListener("scroll", scroll, options);
    document.addEventListener("visibilitychange", scheduleWhenIdle, options);
    scheduleWhenIdle();

    // Next.js가 홈을 Activity로 숨길 때도 예약한 창과 열린 창을 모두 정리한다.
    return () => {
      controller.abort();
      window.clearTimeout(timer);
      setOpen(false);
    };
  }, []);

  return [open, setOpen] as const;
}
