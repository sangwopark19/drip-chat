"use client";

import Link from "next/link";
import { useLayoutEffect, useRef, useState } from "react";
import { cn } from "@/lib/utils";

/** 태그. 접으면 두 줄까지 보인다. links를 끄면 글자만 둔다(편집기 미리보기) */
export function WorkTags({ tags, links = true }: { tags: string[]; links?: boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [clipped, setClipped] = useState(false);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const measure = () => setClipped(el.scrollHeight - el.clientHeight > 4);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, [tags, open]);
  if (!tags.length) return null;
  const item = "inline-flex min-h-11 min-w-11 max-w-full items-center px-1.5";
  return (
    <div className="flex flex-col items-start text-sub text-subtle">
      <div ref={ref} className={cn("-mx-1.5 flex max-w-[calc(100%+0.75rem)] flex-wrap", !open && "max-h-[5.5rem] overflow-hidden")}>
        {tags.map(tag => links
          ? <Link key={tag} href={`/tags/${encodeURIComponent(tag)}`} className={cn(item, "hover:text-foreground")}>#{tag}</Link>
          : <span key={tag} className={item}>#{tag}</span>)}
      </div>
      {(clipped || open) && (
        <button type="button" aria-expanded={open} onClick={() => setOpen(v => !v)} className="min-h-11 font-bold text-primary hover:underline underline-offset-4">
          {open ? "태그 접기" : "태그 더 보기"}
        </button>
      )}
    </div>
  );
}
