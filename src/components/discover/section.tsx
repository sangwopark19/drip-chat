import type { ReactNode } from "react";
import Link from "next/link";
import { ChevronRight } from "lucide-react";
import { CharacterCard, CharacterCardSkeleton } from "@/components/character/character-card";
import { HScroll } from "@/components/common/h-scroll";
import type { CharacterCardData } from "@/lib/queries/characters";

export function CharacterRow({
  title,
  href,
  items,
  liked,
  description,
  ranked,
}: {
  title: string;
  href?: string;
  items: CharacterCardData[];
  /** 모든 카드에 좋아요 토글을 이 초기값으로 띄운다 */
  liked?: boolean;
  description?: string;
  /** 카드에 순위 숫자를 붙인다 */
  ranked?: boolean;
}) {
  if (!items.length) return null;
  return (
    <section className="flex flex-col gap-3">
      <div className="flex items-end justify-between gap-3">
        <div className="flex min-w-0 flex-col gap-0.5">
          <h2 className="truncate text-lg font-bold tracking-tight">{title}</h2>
          {description && <p className="truncate text-xs text-muted-foreground">{description}</p>}
        </div>
        {href && (
          <Link href={href} className="flex shrink-0 items-center text-xs text-muted-foreground hover:text-foreground">
            전체보기 <ChevronRight className="size-4" />
          </Link>
        )}
      </div>
      <HScroll>
        {items.map((c, i) => (
          <CharacterCard
            key={c.id}
            c={c}
            rank={ranked ? i + 1 : undefined}
            liked={liked}
            className="w-[42%] shrink-0 snap-start sm:w-[30%] md:w-[23%] lg:w-[18.5%]"
          />
        ))}
      </HScroll>
    </section>
  );
}

export function CharacterGrid({
  items,
  ranked,
  liked,
  empty,
}: {
  items: CharacterCardData[];
  ranked?: boolean;
  liked?: boolean;
  /** 결과가 없을 때 보여 줄 내용 */
  empty?: ReactNode;
}) {
  if (!items.length) {
    return empty ?? <p className="py-20 text-center text-sm text-muted-foreground">조건에 맞는 캐릭터가 없어요.</p>;
  }
  return (
    <div className="grid grid-cols-2 gap-x-3 gap-y-6 sm:grid-cols-3 md:grid-cols-4 xl:grid-cols-5">
      {items.map((c, i) => (
        <CharacterCard key={c.id} c={c} rank={ranked ? i + 1 : undefined} liked={liked} />
      ))}
    </div>
  );
}

/** 빈 상태 안내 + 이동 버튼 */
export function EmptyState({
  icon,
  title,
  description,
  action,
}: {
  icon?: ReactNode;
  title: string;
  description?: ReactNode;
  action?: ReactNode;
}) {
  return (
    <div className="flex flex-col items-center gap-3 rounded-2xl border border-dashed border-border/70 px-6 py-14 text-center">
      {icon && <div className="flex size-12 items-center justify-center rounded-full bg-muted text-muted-foreground">{icon}</div>}
      <div className="flex flex-col gap-1">
        <p className="font-semibold">{title}</p>
        {description && <p className="text-sm leading-relaxed text-muted-foreground">{description}</p>}
      </div>
      {action}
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
