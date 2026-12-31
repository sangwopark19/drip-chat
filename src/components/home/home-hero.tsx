"use client";

import { useRef, useState } from "react";
import { useFormStatus } from "react-dom";
import { ChevronLeft, ChevronRight, Loader2 } from "lucide-react";
import { startChat } from "@/app/(main)/chat/actions";
import { usePosterPreview } from "@/components/character/poster-image";
import { IntentLink as Link } from "@/components/layout/intent-link";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import type { HeroWork } from "./hero-picks";

function StartButton({ left }: { left: number | null }) {
  const { pending } = useFormStatus();
  return (
    <Button type="submit" size="cta" disabled={pending} data-track="home_hero_chat">
      {pending && <Loader2 aria-hidden className="motion-safe:animate-spin" />}
      {left === 0 ? "가입하고 대화하기" : "바로 대화하기"}
    </Button>
  );
}

/**
 * 휴대폰은 화면 끝까지 채운 표지가 아래에서 바탕색으로 녹고, 640px부터는 왼쪽 표지와 오른쪽 글로 나눈다.
 * 넓은 화면은 흐린 표지가 바탕이라 테마와 관계없이 흰 글자를 쓴다.
 */
function Slide({ work, first, left, className }: { work: HeroWork; first: boolean; left: number | null; className?: string }) {
  // 작은 미리보기를 먼저 깔아 원본을 받는 동안에도 표지가 보인다.
  const preview = `url(${JSON.stringify(usePosterPreview(work.imageUrl))})`;
  return (
    <article className={cn("relative isolate aspect-[5/6] max-h-[34rem] w-full shrink-0 snap-start overflow-hidden sm:flex sm:aspect-auto sm:h-[21.25rem] sm:max-h-none sm:items-end sm:rounded-card sm:bg-[#1a141d] sm:text-white lg:h-[25rem]", className)}>
      <span aria-hidden className="absolute -inset-[60px] -z-10 hidden bg-cover bg-[center_20%] brightness-[.38] saturate-125 blur-[50px] sm:block" style={{ backgroundImage: preview }} />
      <Link href={`/character/${work.id}`} aria-label={`${work.name} 작품 보기`}
        className="absolute! inset-0 bg-muted bg-cover bg-top focus-visible:-outline-offset-4 sm:relative! sm:inset-auto sm:aspect-[3/4] sm:h-full sm:shrink-0" style={{ backgroundImage: preview }}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={work.imageUrl} alt="" loading={first ? "eager" : "lazy"} fetchPriority={first ? "high" : "auto"} decoding="async"
          className="size-full object-cover object-top" />
      </Link>
      <span aria-hidden className="pointer-events-none absolute inset-0 bg-[linear-gradient(to_top,var(--background)_42%,color-mix(in_srgb,var(--background)_88%,transparent)_54%,transparent_76%)] sm:hidden" />
      <div className="pointer-events-none absolute inset-x-0 bottom-0 flex flex-col gap-2 px-[var(--catalog-gutter)] pt-5 pb-2 sm:relative sm:min-w-0 sm:flex-1 sm:gap-2.5 sm:p-7 lg:px-11 lg:py-10">
        {work.kicker && <p className="truncate text-label font-bold tracking-[.02em] text-muted-foreground sm:text-white/80">{work.kicker}</p>}
        <h2 className="line-clamp-2 text-display font-bold text-balance [overflow-wrap:anywhere]">{work.name}</h2>
        {work.line && <p className="line-clamp-2 font-serif text-quote font-medium [overflow-wrap:anywhere] sm:text-white/90">{work.line}</p>}
        <form action={startChat} className="pointer-events-auto mt-1.5 flex flex-wrap items-center gap-3">
          <input type="hidden" name="characterId" value={work.id} />
          <input type="hidden" name="scenarioIndex" value="0" />
          <input type="hidden" name="scenarioId" value={work.sceneId} />
          <StartButton left={left} />
          {!!left && <span className="text-sub text-muted-foreground sm:text-white/80">가입 없이 무료 {left}회</span>}
        </form>
      </div>
    </article>
  );
}

/** 홈 대표 작품. left는 비회원이 가입 없이 더 받을 수 있는 답변 수, 회원이면 null이다. slideClassName으로 휴대폰 표지 높이를 줄인다. */
export function HomeHero({ works, left, slideClassName }: { works: HeroWork[]; left: number | null; slideClassName?: string }) {
  const row = useRef<HTMLDivElement>(null);
  const [index, setIndex] = useState(0);
  if (!works.length) return null;

  function go(next: number) {
    const el = row.current;
    const target = el?.children[(next + works.length) % works.length] as HTMLElement | undefined;
    if (el && target) el.scrollTo({
      left: target.offsetLeft - (el.children[0] as HTMLElement).offsetLeft,
      behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth",
    });
  }

  return (
    <section aria-label="오늘의 작품" className="-mx-[var(--catalog-gutter)]">
      <div className="relative">
        <div ref={row}
          onScroll={event => {
            const el = event.currentTarget;
            const [a, b] = [...el.children] as HTMLElement[];
            if (b) setIndex(Math.min(works.length - 1, Math.round(el.scrollLeft / (b.offsetLeft - a.offsetLeft))));
          }}
          className="scrollbar-none relative flex snap-x snap-mandatory overflow-x-auto sm:scroll-px-[var(--catalog-gutter)] sm:gap-[var(--catalog-gutter)] sm:px-[var(--catalog-gutter)]">
          {works.map((work, i) => <Slide key={work.id} work={work} first={i === 0} left={left} className={slideClassName} />)}
        </div>
        {works.length > 1 && ([-1, 1] as const).map(dir => {
          const Icon = dir < 0 ? ChevronLeft : ChevronRight;
          return (
            <button key={dir} type="button" aria-label={dir < 0 ? "이전 작품" : "다음 작품"} onClick={() => go(index + dir)}
              className={`absolute top-1/2 hidden size-11 -translate-y-1/2 place-items-center rounded-full bg-[rgb(14_10_17/0.6)] text-white hover:bg-[rgb(14_10_17/0.8)] lg:grid ${dir < 0 ? "left-[calc(var(--catalog-gutter)+0.75rem)]" : "right-[calc(var(--catalog-gutter)+0.75rem)]"}`}>
              <Icon aria-hidden className="size-[22px]" />
            </button>
          );
        })}
      </div>
      {works.length > 1 && (
        <div className="-mb-3.5 flex justify-center max-sm:-mt-1">
          {works.map((work, i) => (
            <button key={work.id} type="button" aria-label={`${work.name} 보기`} aria-current={i === index ? "true" : undefined} onClick={() => go(i)}
              className="group grid size-11 items-center justify-items-center px-[3px] first:justify-items-end last:justify-items-start focus-visible:-outline-offset-2">
              <span className="h-1.5 w-1.5 rounded-full bg-input transition-[width] group-aria-[current]:w-[18px] group-aria-[current]:bg-primary" />
            </button>
          ))}
        </div>
      )}
    </section>
  );
}
