"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { cn } from "@/lib/utils";

/** 가려진 쪽 끝을 흐리게 하는 너비 */
const FADE = "1.75rem";

/**
 * 분류 탭 줄. 좁은 화면에서 한 줄에 다 들어가지 않으면 옆으로 넘기고, 가려진 쪽 끝을 흐리게 해서 탭이 더 있다는 걸 보여 준다.
 * 고른 탭(aria-current)이 보이게 가운데로 옮긴다. 제작 화면 탭 줄(character-editor/editor-tab-bar.tsx)과 같은 방식이다.
 * 내 캐릭터 분류 탭(my-characters/my-character-list.tsx)과 탐색 탭 줄(discover/discover-tab-list.tsx), 알림 종류 줄(app/(main)/notifications)이 쓴다.
 */
export function TabScroller({ active, className, children }: { active: string; className?: string; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const [edges, setEdges] = useState({ start: false, end: false });

  useEffect(() => {
    const scroller = ref.current;
    if (!scroller) return;
    const measure = () => {
      const start = scroller.scrollLeft > 2;
      const end = scroller.scrollLeft + scroller.clientWidth < scroller.scrollWidth - 2;
      setEdges((e) => (e.start === start && e.end === end ? e : { start, end }));
    };
    measure();
    scroller.addEventListener("scroll", measure, { passive: true });
    const observer = new ResizeObserver(measure);
    observer.observe(scroller);
    return () => {
      scroller.removeEventListener("scroll", measure);
      observer.disconnect();
    };
  }, []);

  useEffect(() => {
    const scroller = ref.current;
    const current = scroller?.querySelector<HTMLElement>('[aria-current="page"], [aria-current="true"]');
    if (!scroller || !current) return;
    const left = current.offsetLeft - (scroller.clientWidth - current.offsetWidth) / 2;
    scroller.scrollTo({ left: Math.max(0, left), behavior: "instant" });
  }, [active]);

  const mask =
    edges.start || edges.end
      ? `linear-gradient(to right, ${edges.start ? `transparent, #000 ${FADE}` : "#000"}, ${edges.end ? `#000 calc(100% - ${FADE}), transparent` : "#000"})`
      : undefined;

  return (
    <div
      ref={ref}
      className={cn("relative overflow-x-auto scrollbar-none", className)}
      style={mask ? { maskImage: mask, WebkitMaskImage: mask } : undefined}
    >
      {children}
    </div>
  );
}
