import { homeSerif } from "@/lib/fonts";
import { Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { BookOpen, ChevronLeft, Globe, Link2, Plus } from "lucide-react";
import { CARD } from "@/components/home/home-sections";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { formatDate } from "@/lib/format";
import { requireUser } from "@/lib/session";
import { WORLD_REVIEW_LABEL, WORLDS_MAX } from "@/lib/worlds/shared";
import { listWorlds } from "@/lib/worlds/store";
import { cn } from "@/lib/utils";

export const metadata: Metadata = { title: "내 세계관" };

/** 내 세계관: 여러 작품이 함께 쓰는 세계관 설정·로어북을 만들고 고친다. 세계관은 만든 제작자에게만 보인다 */
export default function MyWorldsPage() {
  return (
    <div className={`${homeSerif.variable} mx-auto flex w-full max-w-4xl flex-col gap-5 px-4 py-6 sm:px-6 sm:py-8`}>
      <div className="flex flex-col gap-2">
        <Link href="/my/characters" className="flex w-fit items-center gap-0.5 text-sm text-muted-foreground hover:text-foreground">
          <ChevronLeft className="size-4" /> 내 캐릭터
        </Link>
        <h1 className="font-serif text-2xl font-bold tracking-tight lg:text-[30px]">내 세계관</h1>
        <p className="text-sm leading-relaxed text-muted-foreground">
          세계관 설정과 로어북을 한 번 만들어 여러 작품에 연결해요. 세계관을 고치면 연결한 모든 작품에 반영돼요. 공개한 작품에 연결한
          세계관은 고친 내용이 심사를 통과한 뒤에 반영돼요.
        </p>
      </div>
      <Suspense fallback={<MyWorldsSkeleton />}>
        <MyWorlds />
      </Suspense>
    </div>
  );
}

async function MyWorlds() {
  const me = await requireUser("/my/worlds");
  const worlds = await listWorlds(me.id);
  const full = worlds.length >= WORLDS_MAX;

  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-center justify-between gap-3">
        <span className="text-sm tabular-nums text-muted-foreground">
          {worlds.length}/{WORLDS_MAX}개
        </span>
        {full ? (
          <span className="text-xs text-muted-foreground">세계관은 {WORLDS_MAX}개까지 만들 수 있어요</span>
        ) : (
          <Button asChild className="h-10 rounded-xl px-3.5 font-semibold">
            <Link href="/my/worlds/new">
              <Plus /> 세계관 만들기
            </Link>
          </Button>
        )}
      </div>

      {worlds.length === 0 ? (
        <div className={cn("flex flex-col items-center gap-3 rounded-2xl px-6 py-16 text-center", CARD)}>
          <span className="flex size-12 items-center justify-center rounded-full bg-primary/12 text-primary">
            <Globe className="size-6" />
          </span>
          <div className="flex flex-col gap-1">
            <p className="font-semibold">아직 만든 세계관이 없어요</p>
            <p className="text-sm text-muted-foreground">같은 배경을 쓰는 작품이 여러 개라면 세계관으로 묶어 한 번에 관리해 보세요.</p>
          </div>
        </div>
      ) : (
        <ul className="flex flex-col gap-3">
          {worlds.map((world) => (
            <li key={world.id}>
              <Link
                href={`/my/worlds/${world.id}`}
                className="flex flex-col gap-2 rounded-2xl border border-border/70 bg-card p-4 transition-colors hover:bg-accent/40"
              >
                <span className="flex items-center justify-between gap-3">
                  <span className="flex min-w-0 items-center gap-2 font-semibold">
                    <Globe className="size-4 shrink-0 text-primary" />
                    <span className="truncate">{world.name}</span>
                    {world.reviewStatus !== "approved" && (
                      <span
                        className={
                          world.reviewStatus === "rejected"
                            ? "shrink-0 rounded-full bg-destructive/15 px-2 py-0.5 text-[11px] font-semibold text-destructive"
                            : "shrink-0 rounded-full bg-amber-500/15 px-2 py-0.5 text-[11px] font-semibold text-amber-400"
                        }
                      >
                        {WORLD_REVIEW_LABEL[world.reviewStatus]}
                      </span>
                    )}
                  </span>
                  <span className="shrink-0 text-xs text-muted-foreground">수정 {formatDate(world.updatedAt)}</span>
                </span>
                <span className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs tabular-nums text-muted-foreground">
                  <span>세계관 설정 {world.promptLength.toLocaleString()}자</span>
                  <span className="flex items-center gap-1">
                    <BookOpen className="size-3.5" /> 로어북 {world.lorebookCount}개
                  </span>
                  <span className="flex items-center gap-1">
                    <Link2 className="size-3.5" /> 연결한 작품 {world.linkedCount}개
                  </span>
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function MyWorldsSkeleton() {
  return (
    <div className="flex flex-col gap-4">
      <Skeleton className="h-9 w-full rounded-xl" />
      {Array.from({ length: 3 }, (_, i) => (
        <Skeleton key={i} className="h-20 w-full rounded-2xl" />
      ))}
    </div>
  );
}
