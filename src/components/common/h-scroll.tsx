"use client";

import { useRef, type ReactNode } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";

/** 가로 스크롤 줄 + 데스크톱 좌우 버튼 */
export function HScroll({ children }: { children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const scroll = (dir: number) => ref.current?.scrollBy({ left: dir * ref.current.clientWidth * 0.8, behavior: "smooth" });
  return (
    <div className="group/scroll relative">
      <div ref={ref} className="scrollbar-none -mx-4 flex snap-x gap-3 overflow-x-auto px-4 sm:-mx-6 sm:px-6">
        {children}
      </div>
      <button
        type="button"
        onClick={() => scroll(-1)}
        aria-label="이전"
        className="absolute -left-3 top-[38%] hidden size-9 items-center justify-center rounded-full border bg-popover/90 shadow-lg backdrop-blur transition group-hover/scroll:flex"
      >
        <ChevronLeft className="size-5" />
      </button>
      <button
        type="button"
        onClick={() => scroll(1)}
        aria-label="다음"
        className="absolute -right-3 top-[38%] hidden size-9 items-center justify-center rounded-full border bg-popover/90 shadow-lg backdrop-blur transition group-hover/scroll:flex"
      >
        <ChevronRight className="size-5" />
      </button>
    </div>
  );
}
