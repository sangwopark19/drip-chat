import type { ReactNode } from "react";
import { IntentLink as Link } from "@/components/layout/intent-link";
import { CardLikeToggle } from "@/components/discover/card-like-toggle";
import { PosterImage } from "./poster-image";
import type { CharacterCardData } from "@/lib/queries/characters";
import { cardLine } from "@/lib/character-intro";
import { pairingBadges, type PairingBadgeLabel } from "@/lib/pairing";
import { cn } from "@/lib/utils";

/** 카드가 쓰는 값. 브라우저로 목록을 보낼 때는 이 값만 추리고 tagline에 cardLine 결과를 넣는다 */
export type CardWork = Pick<CharacterCardData, "id" | "name" | "imageUrl" | "isAdult" | "pairing" | "tagline"> & { description?: string };

/** 표지(3:4)와 그 아래 이름·관계·이야기 한 줄. 작품 카드의 유일한 모양이며 표지 위 표시만 mark로 받는다 */
export function CardFrame({ imageUrl, name, pairing = "", line, priority, mark }: {
  imageUrl: string | null;
  name: string;
  pairing?: string;
  line?: string;
  priority?: boolean;
  mark?: ReactNode;
}) {
  const [label, ...others] = pairingBadges(pairing);
  return (
    <>
      <span className="relative block aspect-[3/4] w-full overflow-hidden rounded-poster bg-muted">
        <PosterImage src={imageUrl} priority={priority} />
        {mark}
      </span>
      <span className="flex min-w-0 flex-col gap-0.5 pt-2">
        <span className="flex min-w-0 items-baseline gap-1.5">
          <span className="min-w-0 flex-1 truncate text-name font-bold group-hover:text-primary">{name}</span>
          {label && !others.length && <span className="shrink-0 text-label font-bold text-subtle">{label}</span>}
        </span>
        {line && <span className="line-clamp-2 font-serif text-line [overflow-wrap:anywhere] text-muted-foreground">{line}</span>}
      </span>
    </>
  );
}

/** 실제 목록과 제작 중 공개 미리보기가 함께 쓰는 카드 내용. rank는 순위 줄·랭킹에서만 넘긴다 */
export function CoverCardContent({ c, rank, priority }: { c: Omit<CardWork, "id">; rank?: number; priority?: boolean }) {
  return (
    <CardFrame imageUrl={c.imageUrl} name={c.name} pairing={c.pairing} line={cardLine(c)} priority={priority}
      mark={
        <>
          {rank !== undefined && (
            <span className="absolute top-1 left-2.5 text-[2.5rem] leading-none font-extrabold text-white italic tabular-nums [text-shadow:0_2px_14px_rgb(0_0_0/0.7),0_0_3px_rgb(0_0_0/0.55)] lg:text-[3.25rem]">
              {rank}<span className="sr-only">위</span>
            </span>
          )}
          {c.isAdult && (
            <span aria-label="19세 이상" className={cn("absolute top-1.5 rounded bg-red-700 px-1.5 py-0.5 text-xs font-bold text-white", rank === undefined ? "left-1.5" : "right-1.5")}>19</span>
          )}
        </>
      }
    />
  );
}

/** 작품 카드. liked를 넘기면 표지 위에 관심 토글을 둔다 */
export function CharacterCard({ c, liked, className, ...props }: { c: CardWork; rank?: number; priority?: boolean; liked?: boolean; className?: string }) {
  const card = (
    <Link href={`/character/${c.id}`} data-poster=""
      className={cn("group relative flex min-w-0 flex-col rounded-poster", liked === undefined && className)}>
      <CoverCardContent c={c} {...props} />
    </Link>
  );
  if (liked === undefined) return card;
  return (
    <div className={cn("relative min-w-0", className)}>
      {card}
      <CardLikeToggle characterId={c.id} name={c.name} initialLiked={liked} className="absolute top-1 right-1" />
    </div>
  );
}

/** 관계 장르 표시 */
export function PairingBadge({ label, className }: { label: PairingBadgeLabel; className?: string }) {
  return (
    <span className={cn("flex h-4 shrink-0 items-center rounded bg-muted px-1 text-xs font-bold leading-none text-muted-foreground", className)}>
      {label}
    </span>
  );
}

export function CharacterCardSkeleton() {
  return (
    <div className="flex flex-col gap-1.5">
      <div className="mb-0.5 aspect-[3/4] animate-pulse rounded-poster bg-muted" />
      <div className="h-4 w-3/4 animate-pulse rounded bg-muted" />
      <div className="h-3 w-full animate-pulse rounded bg-muted" />
    </div>
  );
}
