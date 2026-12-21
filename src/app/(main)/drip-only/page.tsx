import { Suspense } from "react";
import Link from "next/link";
import { CollectionList, genreMetadata } from "@/components/discover/genre-shelf";
import { Gem } from "lucide-react";
import { DiscoverTabs } from "@/components/discover/discover-tabs";
import { CoverGridSkeleton } from "@/components/discover/tab-board";
import { EXCLUSIVE_LOCK_DAYS, STAR_NAME } from "@/lib/config";
import { EXCLUSIVE_BONUS_RATE, EXCLUSIVE_NEW_BONUS_RATE } from "@/lib/creator";
import { homeSerif } from "@/lib/fonts";
import { cn } from "@/lib/utils";

export const generateMetadata = () => genreMetadata("drip-only");

export default function DripOnlyPage(props: PageProps<"/drip-only">) {
  return (
    <div className={cn(homeSerif.variable, "catalog-width flex flex-col gap-6 pb-6")}>
      <DiscoverTabs />
      <section className="flex flex-col gap-3 rounded-3xl border border-border/60 bg-card p-5 shadow-[0_2px_12px_rgb(0_0_0/0.04)] sm:flex-row sm:items-center sm:gap-5 sm:p-6 lg:p-7">
        <div className="bg-brand flex size-12 shrink-0 items-center justify-center rounded-2xl text-white">
          <Gem className="size-6" />
        </div>
        <div className="flex min-w-0 flex-1 flex-col gap-1">
          <h1 className="text-xl font-bold tracking-tight lg:text-[26px]">아른 온리</h1>
          <p className="text-sm leading-relaxed text-muted-foreground">
            제작자가 아른에서만 공개하기로 한 작품이에요. 다른 곳에서는 만날 수 없어요.
          </p>
          <p className="text-xs leading-relaxed text-muted-foreground/80">
            아른 온리 작품은 제작자 등급별 배분율에 {Math.round(EXCLUSIVE_BONUS_RATE * 100)}%p(전체 공개 후 30일은{" "}
            {Math.round((EXCLUSIVE_BONUS_RATE + EXCLUSIVE_NEW_BONUS_RATE) * 100)}%p)를 더해 {STAR_NAME}으로 정산해 드려요. 한 번 켜면{" "}
            {EXCLUSIVE_LOCK_DAYS}일 동안 유지돼요.
          </p>
        </div>
        <Link
          href="/my/characters"
          className="shrink-0 self-start rounded-full border border-border/70 bg-card px-4 py-2 text-xs font-medium text-muted-foreground shadow-sm transition hover:text-foreground sm:self-center"
        >
          내 캐릭터 관리
        </Link>
      </section>
      <Suspense fallback={<CoverGridSkeleton />}>
        <CollectionList genre="drip-only" searchParams={props.searchParams} />
      </Suspense>
    </div>
  );
}
