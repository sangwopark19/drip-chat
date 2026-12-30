"use client";

import { useOptimistic, useTransition } from "react";
import { useRouter } from "next/navigation";

/** 같은 화면의 선택을 즉시 표시하고, 이동이 끝나거나 취소되면 서버가 준 선택으로 돌아간다. */
export function useChoiceNavigation({ replace = false, scroll = false } = {}) {
  const router = useRouter();
  const [, start] = useTransition();
  const [target, select] = useOptimistic<string | null>(null);

  function navigate(href: string, selected: boolean) {
    return (event: { preventDefault(): void }) => {
      // Link가 처리하는 일반 이동만 받는다. 새 탭, 주소 복사, JS 없는 이동은 그대로 둔다.
      event.preventDefault();
      if (selected || target === href || (!target && href === location.pathname + location.search && !location.hash)) return;
      start(() => {
        select(href);
        if (replace) router.replace(href, { scroll });
        else router.push(href, { scroll });
      });
    };
  }

  return { target, navigate };
}
