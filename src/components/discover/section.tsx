import type { ReactNode } from "react";
import { CharacterCard, CharacterCardSkeleton } from "@/components/character/character-card";
import type { CharacterCardData } from "@/lib/queries/characters";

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
    <div className="poster-grid">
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
    <div className="flex flex-col items-center gap-3 border-y px-4 py-12 text-center">
      {icon && <div className="flex size-12 items-center justify-center rounded-full bg-primary/12 text-primary">{icon}</div>}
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
    <div className="poster-grid">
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
      <div className="poster-shelf">
        {Array.from({ length: 6 }, (_, i) => (
          <div key={i} className="min-w-0">
            <CharacterCardSkeleton />
          </div>
        ))}
      </div>
    </div>
  );
}
