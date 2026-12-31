"use client";

import { HideAppHeader } from "@/components/layout/hide-app-header";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";
import { BESIDE_ART, COLUMNS, STORY_BAR, TALK } from "./story-layout";

/** 대화방을 여는 동안의 자리. 가입한 뒤 체험 대화를 옮기는 화면도 같은 모양이라 대화방이 이어서 열린 것처럼 보인다. 칸 이름(story-layout)이 클라이언트 파일에 있어 이 파일도 클라이언트에 둔다. */
export function ChatSkeleton() {
  return (
    <div className="flex h-dvh flex-col overflow-hidden">
      <HideAppHeader desktop zeroHeight />
      <div className={STORY_BAR}>
        <Skeleton className="ml-11 size-[2.125rem] rounded-full" />
        <Skeleton className="h-5 w-32" />
      </div>
      <div className={cn(COLUMNS, "min-h-0 flex-1 overflow-hidden lg:flex lg:gap-[var(--catalog-gutter)]")}>
        <Skeleton className="mt-7 hidden aspect-[3/4] w-[300px] shrink-0 self-start rounded-card lg:block" />
        <div className={cn(TALK, "h-full justify-end")}>
          <Skeleton className="h-28 w-4/5 rounded-card" />
          <Skeleton className="ml-auto h-12 w-1/2 rounded-card" />
          <Skeleton className="h-24 w-2/3 rounded-card" />
        </div>
      </div>
      <div className="border-t py-3">
        <div className={COLUMNS}>
          <div className={cn("px-[var(--catalog-gutter)] lg:px-0", BESIDE_ART)}><Skeleton className="h-12 rounded-3xl" /></div>
        </div>
      </div>
    </div>
  );
}
