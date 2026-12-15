import Link from "next/link";
import { AdHomeView } from "./ad-home-view";
import { ChevronRight, Gift, MessageCircle } from "lucide-react";
import { withNext } from "@/components/auth/safe-next";
import { CARD, Pairings } from "@/components/home/home-sections";
import { POINT_NAME, SIGNUP_BONUS } from "@/lib/config";
import type { AdHomeData } from "@/lib/queries/ad-home";
import { cn } from "@/lib/utils";

/** 표지를 누르면 작품 전체, 가입과 로그인은 같은 첫 장면으로 연결한다. */
export function AdHome({ ad }: { ad: AdHomeData }) {
  return (
    <section
      aria-label="AI 캐릭터와 첫 대화"
      className={cn(
        CARD,
        "grid grid-cols-[min(34%,21vh)_minmax(0,1fr)] items-center gap-x-3 rounded-2xl px-3.5 pt-3.5 pb-1",
        "sm:grid-cols-[11rem_minmax(0,1fr)] sm:gap-x-7 sm:rounded-3xl sm:p-6 xl:grid-cols-[11rem_minmax(0,1fr)_18rem] xl:gap-x-9",
      )}
    >
      <AdHomeView />
      <Link
        href={`/character/${ad.id}`}
        prefetch={false}
        aria-label={`${ad.name} 작품 소개 보기`}
        className="group aspect-[3/4] overflow-hidden rounded-xl bg-muted sm:row-span-2 xl:row-span-1"
      >
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={ad.imageUrl} alt="" fetchPriority="high" className="size-full object-cover object-top motion-safe:transition-transform group-hover:scale-[1.03]" />
      </Link>
      <div className="flex min-w-0 flex-col gap-1.5 sm:gap-3">
        <div className="flex min-w-0 items-center gap-1.5">
          <h1 className="shrink-0 font-serif text-lg font-bold tracking-tight sm:text-2xl">{ad.name}</h1>
          <Pairings pairing="bl" />
          <span className="truncate text-xs text-muted-foreground sm:ml-1 sm:text-sm">{ad.scene}</span>
        </div>
        <p className="text-balance text-[13px] leading-[1.45] text-muted-foreground sm:text-base">
          친구 결혼식까지 30일. 담당 플래너는 6년&nbsp;전 내 첫사랑이다.
        </p>
        <blockquote className="line-clamp-3 font-serif text-base leading-snug font-medium tracking-tight sm:text-2xl">
          “{ad.quote}”
        </blockquote>
      </div>
      <div className="col-span-full mt-2.5 sm:col-span-1 sm:mt-4 xl:mt-0">
        {ad.bonusEnabled && (
          <p className="mb-2 flex items-center justify-center gap-1.5 text-[13px] font-medium sm:text-sm">
            <Gift aria-hidden className="size-4 text-primary" />
            신규 가입 시 <strong className="text-primary">{SIGNUP_BONUS.toLocaleString("ko-KR")}{POINT_NAME}</strong>
          </p>
        )}
        <Link
          data-track="ad_home_chat"
          prefetch={false}
          href={withNext("/signup", ad.next)}
          className="bg-brand flex min-h-12 items-center justify-center gap-2 rounded-xl px-3 py-2 text-center text-base font-semibold text-white shadow-md shadow-primary/20 transition hover:brightness-110"
        >
          <MessageCircle aria-hidden className="size-5 shrink-0" />
          가입하고 {ad.name}과 대화하기
        </Link>
        <div className="flex flex-wrap items-center justify-evenly text-xs font-medium text-muted-foreground sm:text-[13px]">
          <Link href={withNext("/login", ad.next)} prefetch={false} className="flex min-h-11 items-center px-1 hover:text-primary">
            기존 회원 로그인
          </Link>
          <Link data-track="ad_home_browse" href="/ranking?period=all" prefetch={false} className="flex min-h-11 items-center px-1 hover:text-primary">
            다른 작품 보기
          </Link>
          {ad.offer && (
            <Link data-track="ad_home_offer" href={ad.offer} prefetch={false} className="flex min-h-11 items-center px-1 hover:text-primary">
              충전 2배 쿠폰 <ChevronRight aria-hidden className="size-3.5" />
            </Link>
          )}
        </div>
      </div>
    </section>
  );
}
