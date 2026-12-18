"use client";

import { useEffect, useRef, useState } from "react";
import { TabsList, TabsTrigger } from "@/components/ui/tabs";
import type { EditorTab } from "@/lib/validation/character";
import { cn } from "@/lib/utils";

/** 가려진 쪽 끝을 흐리게 하는 너비 */
const FADE = "1.75rem";

/**
 * 제작 화면 탭 줄 (밑줄 탭). 한 줄에 다 들어가지 않으면 옆으로 넘기고, 가려진 쪽 끝을 흐리게 해서 탭이 더 있다는 걸 보여 준다.
 * 탭이 바뀌면 고른 탭이 보이게 가운데로 옮긴다(처음 열 때는 바로, 그 뒤로는 부드럽게).
 */
export function EditorTabBar({
  tabs,
  active,
  label,
  problemTabs,
}: {
  tabs: readonly EditorTab[];
  active: EditorTab;
  label: (tab: EditorTab) => string;
  problemTabs: ReadonlyMap<EditorTab, number>;
}) {
  const scrollerRef = useRef<HTMLDivElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const movedRef = useRef(false);
  const [edges, setEdges] = useState({ start: false, end: false });

  useEffect(() => {
    const scroller = scrollerRef.current;
    if (!scroller) return;
    const measure = () => {
      const start = scroller.scrollLeft > 2;
      const end = scroller.scrollLeft + scroller.clientWidth < scroller.scrollWidth - 2;
      setEdges((e) => (e.start === start && e.end === end ? e : { start, end }));
    };
    measure();
    scroller.addEventListener("scroll", measure, { passive: true });
    // 화면 폭이 바뀌거나 마지막 탭 이름이 바뀌면(등록 뒤 「수정 및 등록」) 다시 잰다.
    const observer = new ResizeObserver(measure);
    observer.observe(scroller);
    if (listRef.current) observer.observe(listRef.current);
    return () => {
      scroller.removeEventListener("scroll", measure);
      observer.disconnect();
    };
  }, []);

  useEffect(() => {
    const scroller = scrollerRef.current;
    const trigger = scroller?.querySelector<HTMLElement>(`[data-tab="${active}"]`);
    if (!scroller || !trigger) return;
    const left = trigger.offsetLeft - (scroller.clientWidth - trigger.offsetWidth) / 2;
    scroller.scrollTo({ left: Math.max(0, left), behavior: movedRef.current && !window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "smooth" : "instant" });
    movedRef.current = true;
  }, [active]);

  const mask =
    edges.start || edges.end
      ? `linear-gradient(to right, ${edges.start ? `transparent, #000 ${FADE}` : "#000"}, ${edges.end ? `#000 calc(100% - ${FADE}), transparent` : "#000"})`
      : undefined;

  return (
    <div
      ref={scrollerRef}
      className="relative overflow-x-auto px-4 scrollbar-none lg:px-0"
      style={mask ? { maskImage: mask, WebkitMaskImage: mask } : undefined}
    >
      <TabsList ref={listRef} variant="line" className="h-12 w-max gap-5 p-0 group-data-horizontal/tabs:h-12 lg:gap-6">
        {tabs.map((t) => (
          <TabsTrigger
            key={t}
            value={t}
            data-tab={t}
            className={cn(
              "h-full flex-none rounded-none px-0 text-sm text-muted-foreground data-active:font-bold data-active:text-primary dark:data-active:text-primary after:bg-primary",
              "group-data-horizontal/tabs:after:bottom-0 group-data-horizontal/tabs:after:h-[2px]",
            )}
          >
            {label(t)}
            {problemTabs.has(t) && <span className="inline-flex h-5 min-w-5 items-center justify-center rounded-md bg-destructive/10 px-1 text-xs font-bold text-destructive">
              <span className="sr-only">확인할 항목 </span>{problemTabs.get(t)}<span className="sr-only">개</span>
            </span>}
          </TabsTrigger>
        ))}
      </TabsList>
    </div>
  );
}
