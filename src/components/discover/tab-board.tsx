import type { ReactNode } from "react";
import { rankChunks } from "@/components/discover/rank-chunks";
import { CoverCard, QuoteCard, RankRow, type RankRowExtras } from "@/components/home/home-sections";
import type { CharacterCardData } from "@/lib/queries/characters";
import type { QuotedCard } from "@/lib/queries/home";
import { cn } from "@/lib/utils";

/*
 * 탐색 탭(BL·HL·GL·랭킹·신작 랭킹·오늘 신작·아른 온리·공식) 본문. 홈과 같은 규칙을 쓴다:
 * 순위가 있는 목록은 1~3위를 대사 카드로 세우고 4위부터 명조 숫자 줄로, 순위가 없는 목록(최신순·온리·공식)은 표지 격자로 보여 준다.
 * 이 파일을 쓰는 화면은 바깥 요소에 homeSerif.variable을 걸어야 명조가 나온다 (lib/fonts.ts).
 */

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

/** 넓은 화면에서 10위 묶음을 두 단으로 나눌 때 줄 수 (Tailwind가 클래스를 찾도록 그대로 적는다) */
const GRID_ROWS: Record<number, string> = {
  1: "lg:grid-rows-1",
  2: "lg:grid-rows-2",
  3: "lg:grid-rows-3",
  4: "lg:grid-rows-4",
  5: "lg:grid-rows-5",
};

/** 대사 카드로 세우는 순위 */
const PODIUM = 3;

/**
 * 순위 목록. 1~3위는 대사 카드(좁은 화면은 가로로 넘기고, 넓은 화면은 한 줄에 세 장), 4위부터는 명조 숫자 줄.
 * 넓은 화면의 줄은 10위 단위(4~10, 11~20 …)로 묶어 묶음마다 앞 절반은 왼쪽, 뒤 절반은 오른쪽 단에 세로로 놓는다 (홈 순위 목록과 같은 읽는 순서).
 */
export function RankBoard({ items, extras }: { items: QuotedCard[]; extras?: RankRowExtras }) {
  const podium = items.slice(0, PODIUM);
  const chunks = rankChunks(items, PODIUM);
  return (
    <div className="flex flex-col gap-7 lg:gap-10">
      <div className="scrollbar-none -mx-4 -my-3 flex snap-x scroll-px-4 gap-3 overflow-x-auto px-4 py-3 sm:-mx-6 sm:scroll-px-6 sm:px-6 lg:mx-0 lg:grid lg:grid-cols-3 lg:gap-6 lg:overflow-visible lg:px-0">
        {podium.map((c, i) => (
          <QuoteCard key={c.id} c={c} rank={i + 1} primary={i === 0} className={podium.length === 1 ? "w-full" : "w-[84%] sm:w-[48%] lg:w-auto"} />
        ))}
      </div>
      {chunks.length > 0 && (
        <div className="flex flex-col gap-1 lg:gap-6">
          {chunks.map(({ start, list }) => (
            <div key={start} className={cn("flex flex-col gap-1 lg:grid lg:grid-flow-col lg:grid-cols-2 lg:gap-x-12", GRID_ROWS[Math.ceil(list.length / 2)])}>
              {list.map((c, i) => (
                <RankRow key={c.id} c={c} rank={start + i + 1} extras={extras} />
              ))}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

/**
 * 순위 없는 목록: 표지 격자. 넓은 화면은 한 줄에 여섯 장 (홈 표지 줄과 같은 크기).
 * 제작자 프로필은 showCreator를 끄고, 관심 캐릭터 화면은 liked로 표지 위 좋아요 토글을 띄운다.
 */
export function CoverGrid({ items, showCreator, liked }: { items: CharacterCardData[]; showCreator?: boolean; liked?: boolean }) {
  return (
    <div className="grid grid-cols-2 gap-x-3 gap-y-7 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6 lg:gap-x-5 lg:gap-y-10">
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

/** 순위 탭 자리 (머리·대사 카드·줄) */
export function RankBoardSkeleton({ header = true }: { header?: boolean }) {
  return (
    <div className="flex flex-col gap-6 lg:gap-8">
      {header && <HeaderSkeleton />}
      <div className="flex gap-3 overflow-hidden lg:grid lg:grid-cols-3 lg:gap-6">
        {Array.from({ length: PODIUM }, (_, i) => (
          <div key={i} className={cn(PULSE, "h-[300px] w-[84%] shrink-0 rounded-3xl sm:w-[48%] lg:h-[372px] lg:w-auto")} />
        ))}
      </div>
      <div className="flex flex-col gap-1 lg:grid lg:grid-cols-2 lg:gap-x-12">
        {Array.from({ length: 6 }, (_, i) => (
          <div key={i} className="flex items-center gap-3.5 py-1.5 lg:gap-5 lg:p-3">
            <div className={cn(PULSE, "size-7 lg:size-10")} />
            <div className={cn(PULSE, "size-[52px] rounded-xl lg:size-[72px]")} />
            <div className="flex flex-1 flex-col gap-2">
              <div className={cn(PULSE, "h-4 w-1/3")} />
              <div className={cn(PULSE, "h-3 w-2/3")} />
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

/** 표지 격자 자리 */
export function CoverGridSkeleton({ header = false, count = 12 }: { header?: boolean; count?: number }) {
  return (
    <div className="flex flex-col gap-6 lg:gap-8">
      {header && <HeaderSkeleton filters={1} />}
      <div className="grid grid-cols-2 gap-x-3 gap-y-7 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6 lg:gap-x-5 lg:gap-y-10">
        {Array.from({ length: count }, (_, i) => (
          <div key={i} className="flex flex-col gap-2.5">
            <div className={cn(PULSE, "aspect-[3/4] rounded-xl lg:rounded-[20px]")} />
            <div className={cn(PULSE, "h-4 w-3/4")} />
            <div className={cn(PULSE, "h-3 w-full")} />
          </div>
        ))}
      </div>
    </div>
  );
}
