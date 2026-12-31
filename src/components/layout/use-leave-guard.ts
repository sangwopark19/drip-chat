"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { guardBack } from "@/lib/back-guard";

/** 방문 기록에서 지금 자리. Navigation API가 없는 브라우저(2025년까지의 Safari·Firefox)는 모른다 */
const historyIndex = () =>
  (window as { navigation?: { currentEntry: { index: number } | null } }).navigation?.currentEntry?.index;

const screenOf = (at: { pathname: string; search: string }) => at.pathname + at.search;

/**
 * 저장하지 않은 글이 있는 동안(active) 화면을 떠나는 길을 붙잡아 묻게 한다. asking이면 확인창을 띄우고 stay·leave로 답한다.
 * - 링크: 라우터보다 먼저 누름을 받아 멈춘다. 나가기로 하면 그 링크를 다시 눌러 원래 동작(기록 바꾸기, 함께 하는 일)을 그대로 살린다.
 * - 브라우저 뒤로·앞으로: 막을 수 없고 옮겨 간 뒤에야 알 수 있다(popstate). 라우터보다 먼저 받아(lib/back-guard.ts) 원래 자리로 되돌린다.
 *   기록을 더하거나 고치지 않으므로 뒤로 한 번은 늘 한 화면이다.
 * 버튼이 부르는 router.push·replace는 잡지 않는다. 새로 고침·탭 닫기·다른 사이트로 가는 길은 쓰는 쪽의 beforeunload가 맡는다.
 */
export function useLeaveGuard(active: boolean) {
  const router = useRouter();
  const [exit, setExit] = useState<{ go: () => void } | null>(null);
  /** 나가기로 정한 이동은 붙잡지 않는다 */
  const passing = useRef(false);

  useEffect(() => {
    if (!active) return;
    passing.current = false;
    const here = screenOf(window.location);
    const home = historyIndex();
    let returning = false;

    function onClick(event: MouseEvent) {
      if (passing.current || event.button || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      const link = event.target instanceof Element && event.target.closest<HTMLAnchorElement>("a[href]");
      if (!link || link.origin !== window.location.origin || link.hasAttribute("download")) return;
      if ((link.target && link.target !== "_self") || screenOf(link) === here) return;
      event.preventDefault();
      event.stopPropagation();
      const href = screenOf(link) + link.hash;
      // 메뉴 안의 링크는 확인창이 뜨면서 메뉴와 함께 사라질 수 있다.
      setExit({ go: () => (link.isConnected ? link.click() : router.push(href)) });
    }

    function onPopState(event: PopStateEvent) {
      if (passing.current) return;
      if (screenOf(window.location) === here) {
        // 되돌아온 자리다. 화면은 바뀐 적이 없으니 라우터에 알리지 않는다.
        if (returning) event.stopImmediatePropagation();
        returning = false;
        return;
      }
      event.stopImmediatePropagation();
      const now = historyIndex();
      const steps = (home !== undefined && now !== undefined && now - home) || -1;
      returning = true;
      window.history.go(-steps);
      setExit({ go: () => window.history.go(steps) });
    }

    document.addEventListener("click", onClick, true);
    const releaseBack = guardBack(onPopState);
    return () => {
      document.removeEventListener("click", onClick, true);
      releaseBack();
      setExit(null);
    };
  }, [active, router]);

  return {
    asking: exit !== null,
    stay: () => setExit(null),
    leave: () => {
      setExit(null);
      passing.current = true;
      exit?.go();
    },
  };
}
