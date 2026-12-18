"use client";

import Link from "next/link";
import { Gift, ChevronRight } from "lucide-react";
import { bannerHasText } from "@/lib/banner-text";
import { Dialog, DialogContent, DialogTitle, DialogTrigger } from "@/components/ui/dialog";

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

/** 모든 행사와 대상 주소를 원래 순서로 보존한다. 읽는 중 자동으로 교체하지 않는다. */
export function Campaigns({ banners }: { banners: BannerData[] }) {
  const first = banners[0];
  if (!first) return null;
  const label = first.title || posterAlt[first.imageUrl ?? ""]?.split(" · ")[0] || first.label || "진행 중인 이벤트";
  return (
    <Dialog>
      <DialogTrigger className="flex min-h-11 min-w-0 items-center gap-1.5 text-sm font-semibold hover:text-primary lg:text-[15px]">
        <Gift aria-hidden className="size-4 shrink-0 text-primary" />
        <span className="truncate">{label}</span>
        <ChevronRight aria-hidden className="size-4 shrink-0" />
      </DialogTrigger>
      <DialogContent aria-describedby={undefined} className="max-h-[85dvh] overflow-y-auto sm:max-w-xl">
        <DialogTitle>이벤트와 소식</DialogTitle>
        {banners.map((b, i) => (
          <Link key={b.id} href={b.href} className="block overflow-hidden rounded-xl border hover:border-primary">
            {b.imageUrl && (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={b.imageUrl} alt={bannerHasText(b) ? "" : posterAlt[b.imageUrl] ?? `${i + 1}번 배너`} className="w-full object-contain" />
            )}
            {bannerHasText(b) && (
              <span className="flex flex-col gap-1 p-3 text-sm">
                {b.label && <span className="text-primary">{b.label}</span>}
                <strong className="text-base">{b.title}</strong>
                {b.subtitle && <span>{b.subtitle}</span>}
                {b.tags.length > 0 && <span className="text-muted-foreground">{b.tags.join(" ")}</span>}
              </span>
            )}
          </Link>
        ))}
      </DialogContent>
    </Dialog>
  );
}
