import Link from "next/link";
import { ChevronRight } from "lucide-react";
import { CharacterCard, CharacterCardSkeleton } from "@/components/character/character-card";
import { HScroll } from "@/components/common/h-scroll";
import type { CharacterCardData } from "@/lib/queries/characters";

export function CharacterRow({ title, href, items }: { title: string; href?: string; items: CharacterCardData[] }) {
  if (!items.length) return null;
  return (
    <section className="flex flex-col gap-3">
      <div className="flex items-center justify-between">
        <h2 className="text-lg font-bold tracking-tight">{title}</h2>
        {href && (
          <Link href={href} className="flex items-center text-xs text-muted-foreground hover:text-foreground">
            전체보기 <ChevronRight className="size-4" />
          </Link>
        )}
      </div>
      <HScroll>
        {items.map((c) => (
          <CharacterCard key={c.id} c={c} className="w-[42%] shrink-0 snap-start sm:w-[30%] md:w-[23%] lg:w-[18.5%]" />
        ))}
      </HScroll>
    </section>
  );
}

export function CharacterGrid({ items, ranked }: { items: CharacterCardData[]; ranked?: boolean }) {
  if (!items.length) {
    return <p className="py-20 text-center text-sm text-muted-foreground">조건에 맞는 캐릭터가 없어요.</p>;
  }
  return (
    <div className="grid grid-cols-2 gap-x-3 gap-y-6 sm:grid-cols-3 md:grid-cols-4 xl:grid-cols-5">
      {items.map((c, i) => (
        <CharacterCard key={c.id} c={c} rank={ranked ? i + 1 : undefined} />
      ))}
    </div>
  );
}

export function GridSkeleton({ count = 10 }: { count?: number }) {
  return (
    <div className="grid grid-cols-2 gap-x-3 gap-y-6 sm:grid-cols-3 md:grid-cols-4 xl:grid-cols-5">
      {Array.from({ length: count }, (_, i) => (
        <CharacterCardSkeleton key={i} />
      ))}
    </div>
  );
}

export function RowSkeleton() {
  return (
    <div className="flex flex-col gap-3">
      <div className="h-6 w-40 animate-pulse rounded bg-muted" />
      <div className="flex gap-3 overflow-hidden">
        {Array.from({ length: 5 }, (_, i) => (
          <div key={i} className="w-[42%] shrink-0 sm:w-[30%] md:w-[23%] lg:w-[18.5%]">
            <CharacterCardSkeleton />
          </div>
        ))}
      </div>
    </div>
  );
}
