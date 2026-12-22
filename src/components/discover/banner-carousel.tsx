"use client";

import Link from "next/link";
import { useRef, useState } from "react";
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

// 글자가 포함된 두 시즌 포스터에만 가로형 문안을 쓴다. 노출 기간과 주소는 운영 설정을 따른다.
const winter = new Map([
  ["/seed/banners/posters/christmas-gift.webp", {
    title: "아른이 준비한 크리스마스 선물", subtitle: "크라운 충전 2배", action: "쿠폰 보기",
    alt: "AREUNXMAS · 최대 5만 크라운 추가 · 1월 3일까지",
  }],
  ["/seed/banners/posters/christmas-contest.webp", {
    title: "크리스마스 공모전", subtitle: "총상금 100만 원", action: "공모전 보기",
    alt: "12월 31일까지 #크리스마스공모전 태그로 응모",
  }],
]);

function Campaign({ banner: b, position }: { banner: BannerData; position: number }) {
  const variant = !bannerHasText(b) && winter.get(b.imageUrl ?? "");
  if (variant) {
    return (
      <Link href={b.href} className="flex size-full flex-col items-start justify-center gap-[1cqw] bg-[#ffdeec] bg-[url(/seed/banners/winter-gifts.webp)] bg-cover bg-[center_62%] pl-[4cqw] text-[#39152b] focus-visible:-outline-offset-2 lg:gap-[0.65cqw] lg:pl-[6.4cqw]">
        <span className="text-[clamp(11px,2.95cqw,24px)] leading-tight font-bold tracking-tight">{variant.title}</span>
        <strong className="text-[clamp(16px,4.9cqw,42px)] leading-tight font-extrabold tracking-tight">{variant.subtitle}</strong>
        <span className="sr-only">{variant.alt}</span>
        <span className="rounded-full bg-[#cf1257] px-[1.9cqw] py-[0.55cqw] text-[clamp(11px,2.3cqw,17px)] font-bold text-white lg:py-2">{variant.action}</span>
      </Link>
    );
  }
  const withText = bannerHasText(b);
  return (
    <Link href={b.href} className="relative flex size-full items-center bg-muted focus-visible:-outline-offset-2">
      {b.imageUrl && (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={b.imageUrl} alt={withText ? "" : `${position}번 이벤트 배너`}
          className={cn("absolute inset-0 size-full", withText ? "object-cover" : "object-contain")} />
      )}
      {withText && (
        <span className="relative flex size-full flex-col justify-center gap-1 bg-linear-to-r from-black/85 via-black/55 to-transparent pr-[18%] pl-[4%] text-white lg:pl-[6.4%]">
          {b.label && <span className="truncate text-xs font-bold sm:text-sm">{b.label}</span>}
          <strong className="line-clamp-2 text-[clamp(16px,3.5cqw,36px)] leading-tight font-extrabold">{b.title}</strong>
          {b.subtitle && <span className="line-clamp-1 text-xs sm:text-base">{b.subtitle}</span>}
          {!!b.tags.length && <span className="hidden truncate text-sm lg:block">{b.tags.join(" ")}</span>}
        </span>
      )}
    </Link>
  );
}

/** 봤던 행사로 직접 돌아갈 수 있도록 넘김 버튼과 스와이프만 사용한다. */
export function Campaigns({ banners }: { banners: BannerData[] }) {
  const [id, setId] = useState<string>();
  const start = useRef<{ x: number; y: number } | null>(null);
  const index = Math.max(0, banners.findIndex(b => b.id === id));
  if (!banners.length) return null;
  function step(direction: number) {
    setId(banners[(index + direction + banners.length) % banners.length].id);
  }
  return (
    <section aria-label="이벤트와 소식" aria-roledescription="슬라이드" className="@container relative aspect-[4.2] w-full min-w-0 min-h-[86px] touch-pan-y touch-pinch-zoom overflow-hidden rounded-xl sm:aspect-[5.2] lg:aspect-[5.85]"
      onTouchStart={e => { start.current = e.touches.length === 1 ? { x: e.touches[0].clientX, y: e.touches[0].clientY } : null; }}
      onTouchCancel={() => { start.current = null; }}
      onTouchEnd={e => {
        const origin = start.current;
        start.current = null;
        if (!origin) return;
        const dx = e.changedTouches[0].clientX - origin.x;
        if (Math.abs(dx) > Math.max(40, Math.abs(e.changedTouches[0].clientY - origin.y))) step(dx < 0 ? 1 : -1);
      }}>
      <div className="size-full" aria-live="polite" aria-atomic="true">
        <Campaign banner={banners[index]} position={index + 1} />
      </div>
      {banners.length > 1 && (
        <>
          {[-1, 1].map(direction => {
            const Icon = direction < 0 ? ChevronLeft : ChevronRight;
            return (
              <button key={direction} type="button" aria-label={direction < 0 ? "이전 배너" : "다음 배너"} onClick={() => step(direction)}
                className={cn("absolute top-1/2 hidden size-11 -translate-y-1/2 items-center justify-center rounded-full text-white lg:flex", direction < 0 ? "left-1" : "right-1")}>
                <Icon className="size-8 rounded-full bg-black/35 p-1.5 hover:bg-black/55" />
              </button>
            );
          })}
          <button type="button" aria-label={`다음 배너 보기, 현재 ${index + 1}/${banners.length}`} onClick={() => step(1)}
            className="absolute right-0 bottom-0 flex min-h-11 min-w-11 items-end justify-end p-2">
            <span className="rounded-full bg-black/60 px-2 text-[11px] leading-5 font-semibold text-white tabular-nums">{index + 1} / {banners.length}</span>
          </button>
        </>
      )}
    </section>
  );
}
