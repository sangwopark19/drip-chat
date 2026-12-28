import Link from "next/link";
import { ChevronRight } from "lucide-react";
import type { BannerData } from "@/components/discover/banner-carousel";

/** 섹션 사이에 끼우는 띠 배너 */
export function StripBanners({ banners }: { banners: BannerData[] }) {
  if (!banners.length) return null;
  return (
    <div className="flex flex-col gap-2">
      {banners.map((b) => (
        <Link
          key={b.id}
          href={b.href}
          className="group relative flex h-16 items-center overflow-hidden rounded-2xl border border-border/70 bg-neutral-950 sm:h-20"
        >
          {b.imageUrl && (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={b.imageUrl} alt="" className="absolute inset-0 size-full object-cover opacity-90 transition group-hover:opacity-100" />
          )}
          {/* 휴대폰은 글자가 그림 위까지 와서 어두운 바탕을 더 길게 깐다 */}
          <div className="absolute inset-0 bg-gradient-to-r from-black/70 via-black/60 via-70% to-black/30 sm:via-black/50 sm:via-50%" />
          <div className="relative flex min-w-0 flex-1 items-center gap-3 px-4 sm:px-6">
            {b.label && (
              <span className="shrink-0 rounded-md bg-white/20 px-2 py-0.5 text-[11px] font-bold text-white backdrop-blur">{b.label}</span>
            )}
            <div className="flex min-w-0 flex-col">
              <p className="truncate text-sm font-bold text-white sm:text-base">{b.title}</p>
              {b.subtitle && <p className="truncate text-xs text-white/90">{b.subtitle}</p>}
            </div>
            <ChevronRight className="ml-auto size-5 shrink-0 text-white" />
          </div>
        </Link>
      ))}
    </div>
  );
}
