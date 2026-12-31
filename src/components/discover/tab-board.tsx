import type { ReactNode } from "react";
import { CharacterCard, CharacterCardSkeleton } from "@/components/character/character-card";
import { ChipRow } from "@/components/ui/chip";
import type { CharacterCardData } from "@/lib/queries/characters";
import { cn } from "@/lib/utils";

/**
 * 탭 바로 아래 고르기 한 줄. 넘치면 옆으로 넘긴다.
 * 탭 이름과 다른 화면(카테고리·태그 하나)만 title을 보이고, 나머지는 화면 읽기용으로만 둔다.
 * note는 순위 기준처럼 목록을 읽는 데 꼭 필요한 한 줄이다.
 */
export function FilterRow({ title, showTitle, note, children }: { title: string; showTitle?: boolean; note?: string; children?: ReactNode }) {
  return (
    <div className="flex flex-col lg:flex-row lg:items-center lg:gap-3">
      {/* 보이는 제목은 다른 화면의 머리(PageHeader)와 같은 크기로, 휴대폰에서는 칩 위 한 줄에 둔다 */}
      <h1 className={showTitle ? "flex min-h-11 min-w-0 items-center text-page font-bold break-keep lg:shrink-0" : "sr-only"}>{title}</h1>
      <ChipRow label="작품 고르기" className="items-center lg:min-w-0 lg:shrink">
        {children}
      </ChipRow>
      {note && <p className="pt-0.5 text-sub whitespace-nowrap text-subtle lg:shrink-0 lg:pt-0">{note}</p>}
    </div>
  );
}

/** 표지 격자. ranked는 서버가 정한 순서대로 순위를, liked는 표지 위 관심 토글을 붙인다 */
export function CoverGrid({ items, liked, ranked }: { items: CharacterCardData[]; liked?: boolean; ranked?: boolean }) {
  return (
    <div className="poster-grid">
      {items.map((c, i) => (
        <CharacterCard key={c.id} c={c} liked={liked} rank={ranked ? i + 1 : undefined} priority={i < 2} />
      ))}
    </div>
  );
}

/** 표지 격자 자리. row는 고르기 한 줄, title은 그 위에 보이는 제목 줄까지 함께 잡는다 */
export function CoverGridSkeleton({ row = false, title = false, count = 12 }: { row?: boolean; title?: boolean; count?: number }) {
  return (
    <div className="flex flex-col gap-2">
      {title && <div className="-mb-2 flex h-11 items-center lg:hidden"><div className="h-7 w-32 animate-pulse rounded bg-muted" /></div>}
      {row && (
        <div className="flex h-11 items-center gap-2">
          {["w-22", "w-24", "w-26"].map(width => <div key={width} className={cn("h-9 animate-pulse rounded-full bg-muted", width)} />)}
        </div>
      )}
      <div className="poster-grid">
        {Array.from({ length: count }, (_, i) => <CharacterCardSkeleton key={i} />)}
      </div>
    </div>
  );
}
