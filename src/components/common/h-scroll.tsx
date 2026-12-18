"use client";

import { Children, useEffect, useRef, useState, type ReactNode } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { cn } from "@/lib/utils";

/** 컨테이너 폭에 맞춰 한 줄씩 넘긴다. 버튼은 그림 위에 놓지 않는다. */
export function HScroll({ children, className, heading, label, posters = false }: {
  children: ReactNode;
  className?: string;
  heading?: ReactNode;
  label?: string;
  posters?: boolean;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [edges, setEdges] = useState({ left: false, right: posters && Children.count(children) > 6 });
  useEffect(() => {
    const row = ref.current;
    if (!row) return;
    const update = () => {
      const left = row.scrollLeft > 2;
      const right = row.scrollLeft + row.clientWidth < row.scrollWidth - 2;
      setEdges(last => last.left === left && last.right === right ? last : { left, right });
    };
    const resize = new ResizeObserver(update);
    resize.observe(row);
    if (row.firstElementChild) resize.observe(row.firstElementChild);
    row.addEventListener("scroll", update, { passive: true });
    update();
    return () => {
      resize.disconnect();
      row.removeEventListener("scroll", update);
    };
  }, [children]);

  function scroll(dir: number) {
    const row = ref.current;
    if (row) row.scrollBy({ left: dir * row.clientWidth * 0.88, behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth" });
  }

  const controls = (edges.left || edges.right) && (
    <div className="hidden shrink-0 items-center gap-2 lg:flex">
      {([-1, 1] as const).map(dir => {
        const Icon = dir < 0 ? ChevronLeft : ChevronRight;
        return (
          <button key={dir} type="button" disabled={dir < 0 ? !edges.left : !edges.right} onClick={() => scroll(dir)}
            aria-label={`${label ?? ""} ${dir < 0 ? "이전" : "다음"}`.trim()}
            className="grid size-9 place-items-center rounded-full border hover:bg-accent disabled:opacity-40">
            <Icon className="size-4" />
          </button>
        );
      })}
    </div>
  );

  return (
    <div className={cn("min-w-0", !heading && "flex items-center gap-3")}>
      {heading && <div className="mb-3 flex min-h-[34px] items-center gap-3 lg:mb-4 lg:min-h-9"><div className="min-w-0 flex-1">{heading}</div>{controls}</div>}
      <div ref={ref} className={cn("min-w-0", posters ? "poster-shelf" : "scrollbar-none relative flex w-full snap-x gap-3 overflow-x-auto", className)}>
        {children}
      </div>
      {!heading && controls}
    </div>
  );
}
