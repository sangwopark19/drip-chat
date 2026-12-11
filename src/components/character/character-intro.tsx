"use client";

import { useId, useLayoutEffect, useRef, useState } from "react";
import { ChevronDown } from "lucide-react";
import { introSections } from "@/lib/character-intro";
import { cn } from "@/lib/utils";

/** 접어 둘 때 보여 줄 높이 (본문 약 6줄) */
const COLLAPSED_CLASS = "max-h-[9.75rem]";

/** 작품 소개: 소개 + 캐릭터 정보를 한 덩어리로, 길면 접어 두고 「더보기」로 펼친다. {{user}}는 '당신', {{char}}는 name으로 바꿔 보여 준다 */
export function CharacterIntro({ name, description, info }: { name: string; description: string; info?: unknown }) {
  const sections = introSections(description, info, name);
  const bodyId = useId();
  const ref = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [overflows, setOverflows] = useState(false);
  const text = sections.join("\n");

  // 접은 높이를 넘는지 실제 높이로 잰다 (글자 수로는 줄바꿈·화면 폭을 알 수 없다).
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const measure = () => setOverflows(el.scrollHeight - el.clientHeight > 4);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, [text]);

  if (!sections.length) return null;
  const collapsed = !open;
  return (
    <section className="flex flex-col gap-2.5" aria-labelledby={`${bodyId}-title`}>
      <h2 id={`${bodyId}-title`} className="text-base font-bold tracking-tight">
        작품 소개
      </h2>
      <div className="relative">
        <div
          id={bodyId}
          ref={ref}
          className={cn(
            "flex flex-col gap-3 text-[15px] leading-relaxed text-foreground/90",
            collapsed && cn(COLLAPSED_CLASS, "overflow-hidden"),
          )}
        >
          {sections.map((section, i) => (
            <p key={i} className="whitespace-pre-wrap break-words">
              {section}
            </p>
          ))}
        </div>
        {collapsed && overflows && (
          <div aria-hidden className="pointer-events-none absolute inset-x-0 bottom-0 h-10 bg-gradient-to-t from-background to-transparent" />
        )}
      </div>
      {(overflows || open) && (
        <button
          type="button"
          onClick={() => setOpen((v) => !v)}
          aria-expanded={open}
          aria-controls={bodyId}
          className="flex min-h-11 items-center gap-1 self-start rounded-lg px-1 text-sm font-medium text-muted-foreground hover:text-foreground"
        >
          {open ? "접기" : "더보기"}
          <ChevronDown className={cn("size-4 transition", open && "rotate-180")} />
        </button>
      )}
    </section>
  );
}
