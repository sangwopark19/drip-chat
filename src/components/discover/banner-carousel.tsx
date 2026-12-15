"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { bannerHasText } from "@/lib/banner-text";
import { cn } from "@/lib/utils";

export type BannerData = {
  id: string;
  label: string;
  title: string;
  subtitle: string;
  imageUrl: string | null;
  href: string;
  tags: string[];
};

const posterAlt: Record<string, string> = {
  "/seed/banners/posters/christmas-gift.webp": "아른이 준비한 크리스마스 선물 · AREUNXMAS 충전 2배, 최대 5만 크라운 추가 · 1월 3일까지",
  "/seed/banners/posters/christmas-contest.webp": "크리스마스 공모전 · 총상금 100만 원 · 12월 31일까지 #크리스마스공모전 태그로 응모",
};

export function BannerCarousel({ banners }: { banners: BannerData[] }) {
  const carousel = useRef<HTMLDivElement>(null);
  const [index, setIndex] = useState(0);
  const [paused, setPaused] = useState(false);
  const count = banners.length;

  useEffect(() => {
    if (count < 2 || paused) return;
    const t = setInterval(() => {
      // 첫 방문 안내나 팝업이 홈을 가리는 동안 첫 배너가 지나가지 않게 한다.
      if (document.hidden || carousel.current?.closest('[aria-hidden="true"]')) return;
      setIndex((i) => (i + 1) % count);
    }, 5000);
    return () => clearInterval(t);
  }, [count, paused]);

  if (!count) return null;
  const go = (d: number) => setIndex((i) => (i + d + count) % count);

  return (
    <div
      ref={carousel}
      className={cn(
        "relative overflow-hidden rounded-2xl lg:rounded-3xl",
        banners.some((b) => !bannerHasText(b)) ? "aspect-[1600/686]" : "aspect-[2.2/1] sm:aspect-[3.2/1]",
      )}
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      aria-roledescription="carousel"
    >
      <div className="flex h-full transition-transform duration-500 ease-out" style={{ transform: `translateX(-${index * 100}%)` }}>
        {banners.map((b, i) => (
          <Link
            key={b.id}
            href={b.href}
            className="relative block w-full shrink-0"
            aria-hidden={i !== index}
            tabIndex={i === index ? 0 : -1}
          >
            {b.imageUrl && (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={b.imageUrl}
                alt={bannerHasText(b) ? "" : posterAlt[b.imageUrl] ?? `${i + 1}번 배너`}
                className={cn("absolute inset-0 size-full", bannerHasText(b) ? "object-cover" : "object-contain")}
              />
            )}
            {/* 그림에 글자가 든 배너(라벨, 제목, 부제, 태그가 모두 빈 배너)는 그림만 보여 준다 (lib/banner-text.ts) */}
            {bannerHasText(b) && (
              <>
                <div className="absolute inset-0 bg-gradient-to-r from-black/60 via-black/20 to-transparent" />
                <div className="absolute inset-y-0 left-0 flex max-w-[75%] flex-col justify-end gap-1.5 p-5 sm:p-8">
                  {b.label && (
                    <span className="w-fit rounded-md bg-white/20 px-2 py-0.5 text-[11px] font-bold tracking-wide text-white backdrop-blur">
                      {b.label}
                    </span>
                  )}
                  {/* 제목은 홈의 명조(font-serif)로 세운다. 이 글꼴은 홈 화면 바깥 요소가 건다 (lib/fonts.ts) */}
                  <p className="font-serif text-lg font-bold leading-tight tracking-tight text-white sm:text-3xl lg:text-4xl">{b.title}</p>
                  {b.subtitle && <p className="line-clamp-1 text-xs text-white/85 sm:text-sm lg:text-base">{b.subtitle}</p>}
                  {b.tags.length > 0 && <p className="text-[11px] text-white/70 sm:text-xs">{b.tags.join(" ")}</p>}
                </div>
              </>
            )}
          </Link>
        ))}
      </div>
      {count > 1 && (
        <>
          <button
            type="button"
            onClick={() => go(-1)}
            aria-label="이전 배너"
            className="absolute left-1 top-1/2 hidden size-8 -translate-y-1/2 items-center justify-center rounded-full bg-black/40 text-white backdrop-blur sm:flex xl:left-3 xl:size-9"
          >
            <ChevronLeft className="size-5" />
          </button>
          <button
            type="button"
            onClick={() => go(1)}
            aria-label="다음 배너"
            className="absolute right-1 top-1/2 hidden size-8 -translate-y-1/2 items-center justify-center rounded-full bg-black/40 text-white backdrop-blur sm:flex xl:right-3 xl:size-9"
          >
            <ChevronRight className="size-5" />
          </button>
          <div className="absolute bottom-0 right-2 flex sm:bottom-1">
            {banners.map((b, i) => (
              <button
                key={b.id}
                type="button"
                onClick={() => setIndex(i)}
                aria-label={`${i + 1}번 배너`}
                aria-current={i === index ? "true" : undefined}
                className="grid size-6 place-items-center"
              >
                <span className={cn("h-1.5 rounded-full transition-all", i === index ? "w-5 bg-white" : "w-1.5 bg-white/50")} />
              </button>
            ))}
          </div>
        </>
      )}
    </div>
  );
}
