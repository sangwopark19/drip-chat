import type { ReactNode } from "react";
import { CoverCard } from "@/components/home/home-sections";
import type { CharacterCardData } from "@/lib/queries/characters";
import { cn } from "@/lib/utils";

/** 탭 머리: 제목·설명, 오른쪽 위 보조 버튼(랭킹 기준 등), 아래 필터 묶음 */
export function TabHeader({
  title,
  description,
  aside,
  children,
}: {
  title: string;
  description?: ReactNode;
  aside?: ReactNode;
  /** 필터 묶음 (FilterChips variant="segmented") */
  children?: ReactNode;
}) {
  return (
    <div className="flex flex-col gap-3 lg:gap-4">
      <div className="flex items-start justify-between gap-3">
        <div className="flex min-w-0 flex-col gap-1">
          <h1 className="text-xl font-bold tracking-tight lg:text-[26px]">{title}</h1>
          {description && <p className="text-xs leading-relaxed text-muted-foreground lg:text-sm">{description}</p>}
        </div>
        {aside && <div className="shrink-0">{aside}</div>}
      </div>
      {children && <div className="flex flex-wrap items-center gap-2">{children}</div>}
    </div>
  );
}

/** 서버의 기간·정렬 결과를 순서 그대로 표시한다. */
export function RankBoard({ items, metric = "chats" }: { items: CharacterCardData[]; metric?: "likes" | "chats" }) {
  return (
    <div className="poster-grid">
      {items.map((c, i) => (
        <CoverCard key={c.id} c={c} rank={i + 1} likes={metric === "likes" ? c.likeCount : undefined} priority={i < 2} />
      ))}
    </div>
  );
}

/**
 * 순위 없는 목록: 표지 격자. 넓은 화면은 한 줄에 여섯 장 (홈 표지 줄과 같은 크기).
 * 제작자 프로필은 showCreator를 끄고, 관심 캐릭터 화면은 liked로 표지 위 좋아요 토글을 띄운다.
 */
export function CoverGrid({ items, showCreator, liked }: { items: CharacterCardData[]; showCreator?: boolean; liked?: boolean }) {
  return (
    <div className="poster-grid">
      {items.map((c) => (
        <CoverCard key={c.id} c={c} showCreator={showCreator} liked={liked} />
      ))}
    </div>
  );
}

// ── 불러오는 동안 ───────────────────────────────────────────────────────

const PULSE = "animate-pulse rounded bg-muted";

function HeaderSkeleton({ filters = 2 }: { filters?: number }) {
  return (
    <div className="flex flex-col gap-3 lg:gap-4">
      <div className="flex flex-col gap-2">
        <div className={cn(PULSE, "h-6 w-28 lg:h-8")} />
        <div className={cn(PULSE, "h-3.5 w-64 max-w-full")} />
      </div>
      <div className="flex flex-wrap gap-2">
        {Array.from({ length: filters }, (_, i) => (
          <div key={i} className={cn(PULSE, "h-9 rounded-full", i === 1 ? "w-64" : "w-52")} />
        ))}
      </div>
    </div>
  );
}

export function RankBoardSkeleton({ header = true }: { header?: boolean }) {
  return (
    <div className="flex flex-col gap-6 lg:gap-8">
      {header && <HeaderSkeleton />}
      <CoverGridSkeleton />
    </div>
  );
}

/** 표지 격자 자리 */
export function CoverGridSkeleton({ header = false, count = 12 }: { header?: boolean; count?: number }) {
  return (
    <div className="flex flex-col gap-6 lg:gap-8">
      {header && <HeaderSkeleton filters={1} />}
      <div className="poster-grid">
        {Array.from({ length: count }, (_, i) => (
          <div key={i} className="flex flex-col gap-2.5">
            <div className={cn(PULSE, "aspect-[3/4] rounded-[var(--poster-radius)]")} />
            <div className={cn(PULSE, "h-4 w-3/4")} />
            <div className={cn(PULSE, "h-3 w-full")} />
          </div>
        ))}
      </div>
    </div>
  );
}
