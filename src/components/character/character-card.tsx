import { IntentLink as Link } from "@/components/layout/intent-link";
import { Heart } from "lucide-react";
import { CardLikeToggle } from "@/components/discover/card-like-toggle";
import { PosterImage } from "./poster-image";
import type { CharacterCardData } from "@/lib/queries/characters";
import { compactNumber } from "@/lib/format";
import type { PairingBadgeLabel } from "@/lib/pairing";
import { SHOW_PUBLIC_POPULARITY } from "@/lib/public-stats";
import { cn } from "@/lib/utils";

type PosterData = Pick<CharacterCardData, "name" | "imageUrl" | "creatorName" | "chatCount" | "isAdult">;
type PosterProps = {
  c: PosterData;
  rank?: number;
  showCreator?: boolean;
  likes?: number;
  priority?: boolean;
};

/** 실제 목록과 제작 중 공개 미리보기의 공통 표지. 순위와 글은 그림 밖에 둔다. */
export function CoverCardContent({ c, rank, showCreator = true, likes, priority }: PosterProps) {
  const creator = showCreator && c.creatorName ? c.creatorName : null;
  const count = SHOW_PUBLIC_POPULARITY ? (likes ?? c.chatCount) : null;
  return (
    <>
      <span className="relative block aspect-[3/4] w-full overflow-hidden rounded-[var(--poster-radius)] bg-muted">
        <PosterImage src={c.imageUrl} priority={priority} />
        {c.isAdult && (
          <span aria-label="19세 이상" className="absolute top-1.5 left-1.5 rounded bg-red-700 px-1.5 py-0.5 text-xs font-bold text-white">19</span>
        )}
      </span>
      <span className="mt-2 flex min-w-0 items-start gap-2 lg:mt-2.5">
        {rank !== undefined && (
          <span className="shrink-0 font-serif text-2xl leading-tight font-bold text-primary tabular-nums italic lg:text-[29px]">
            {rank}<span className="sr-only">위</span>
          </span>
        )}
        <span className="min-w-0">
          <span className="line-clamp-2 text-base leading-[1.35] font-bold tracking-tight [overflow-wrap:anywhere] group-hover:text-primary lg:text-[17px]">{c.name}</span>
          {(creator || count !== null) && (
            <span className="mt-0.5 flex items-center gap-1 text-[13px] leading-5 text-muted-foreground lg:text-sm">
              {creator && <span className="truncate">{creator}</span>}
              {creator && count !== null && <span aria-hidden>·</span>}
              {count !== null && (
                <span className="inline-flex shrink-0 items-center gap-1 tabular-nums">
                  {likes !== undefined && <Heart aria-hidden className="size-3.5" />}
                  <span className="sr-only">{likes !== undefined ? "좋아요" : "대화"}</span>
                  {compactNumber(count)}
                </span>
              )}
            </span>
          )}
        </span>
      </span>
    </>
  );
}

export function CharacterCard({
  c, liked, className, ...props
}: Omit<PosterProps, "c"> & { c: CharacterCardData; liked?: boolean; className?: string }) {
  const card = (
    <Link href={`/character/${c.id}`} data-poster=""
      className={cn("group relative flex min-w-0 flex-col rounded-[var(--poster-radius)]", liked === undefined && className)}>
      <CoverCardContent c={c} {...props} />
    </Link>
  );
  if (liked === undefined) return card;
  return (
    <div className={cn("relative min-w-0", className)}>
      {card}
      <CardLikeToggle characterId={c.id} name={c.name} initialLiked={liked} className="absolute top-1.5 right-1.5" />
    </div>
  );
}

/** 관계 장르 색 (BL 하늘색·HL 분홍·GL 보라). 상세 화면의 표시 링크도 같은 색을 쓴다 */
export const PAIRING_BADGE_TONE: Record<PairingBadgeLabel, string> = {
  BL: "bg-sky-500/15 text-sky-800 dark:text-sky-300",
  HL: "bg-rose-500/15 text-rose-800 dark:text-rose-300",
  GL: "bg-violet-500/15 text-violet-800 dark:text-violet-300",
};

/** 관계 장르 표시 */
export function PairingBadge({ label, className }: { label: PairingBadgeLabel; className?: string }) {
  return (
    <span className={cn("flex h-4 shrink-0 items-center rounded px-1 text-[10px] font-bold leading-none", PAIRING_BADGE_TONE[label], className)}>
      {label}
    </span>
  );
}

export function CharacterCardSkeleton() {
  return (
    <div className="flex flex-col gap-2">
      <div className="aspect-[3/4] animate-pulse rounded-xl bg-muted" />
      <div className="h-4 w-3/4 animate-pulse rounded bg-muted" />
      <div className="h-3 w-full animate-pulse rounded bg-muted" />
    </div>
  );
}
