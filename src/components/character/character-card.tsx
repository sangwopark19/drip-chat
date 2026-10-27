import Link from "next/link";
import { MessageCircle } from "lucide-react";
import { CardLikeToggle } from "@/components/discover/card-like-toggle";
import type { CharacterCardData } from "@/lib/queries/characters";
import { compactNumber, isNew } from "@/lib/format";
import { pairingBadges } from "@/lib/pairing";
import { cn } from "@/lib/utils";

/**
 * 캐릭터 카드. liked를 넘기면(true/false) 이미지 오른쪽 위에 좋아요 토글을 띄운다.
 * 대표 이미지는 조회 단계에서 비공개 에셋을 건너뛴 첫 이미지다 (lib/queries/characters.ts coverImageUrl).
 */
export function CharacterCard({
  c,
  rank,
  liked,
  className,
}: {
  c: CharacterCardData;
  rank?: number;
  liked?: boolean;
  className?: string;
}) {
  const fresh = isNew(c.publishedAt);
  const badges = pairingBadges(c.pairing);
  return (
    <div className={cn("group relative flex min-w-0 flex-col", className)}>
      <Link href={`/character/${c.id}`} className="flex min-w-0 flex-col gap-2" prefetch={false}>
        <div className="relative aspect-[3/4] overflow-hidden rounded-xl bg-muted">
          {c.imageUrl && (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={c.imageUrl}
              alt=""
              loading="lazy"
              className="size-full object-cover transition duration-300 group-hover:scale-[1.04]"
            />
          )}
          <div className="absolute inset-x-0 bottom-0 h-1/3 bg-gradient-to-t from-black/70 to-transparent" />
          <div className={cn("absolute left-2 top-2 flex flex-wrap gap-1", liked !== undefined ? "right-11" : "right-2")}>
            {rank !== undefined && (
              <span className="flex h-5 min-w-5 items-center justify-center rounded-md bg-black/70 px-1.5 text-xs font-bold text-white">
                {rank}
              </span>
            )}
            {c.isOfficial && <Badge className="bg-brand">공식</Badge>}
            {c.isExclusive && <Badge className="bg-violet-600">온리</Badge>}
            {c.isAdult && <Badge className="bg-red-600">19</Badge>}
          </div>
          <span className="absolute bottom-2 right-2 flex items-center gap-1 rounded-md bg-black/55 px-1.5 py-0.5 text-[11px] font-medium text-white backdrop-blur">
            <MessageCircle className="size-3" />
            {compactNumber(c.chatCount)}
          </span>
        </div>
        <div className="flex min-w-0 flex-col gap-1 px-0.5">
          <p className="flex items-center gap-1 truncate text-sm font-semibold">
            {fresh && (
              <span
                className="flex size-4 shrink-0 items-center justify-center rounded bg-primary text-[10px] font-bold text-white"
                title="신작"
              >
                N
              </span>
            )}
            <span className="truncate">{c.name}</span>
          </p>
          <p className="line-clamp-2 text-xs leading-relaxed text-muted-foreground">{c.description}</p>
          {(badges.length > 0 || c.tags.length > 0) && (
            <p className="flex min-w-0 items-center gap-1 text-[11px] text-muted-foreground/80">
              {badges.map((b) => (
                <PairingBadge key={b} label={b} />
              ))}
              <span className="truncate">{c.tags.slice(0, 4).map((t) => `#${t}`).join(" ")}</span>
            </p>
          )}
          <p className="truncate text-[11px] text-muted-foreground/70">{c.creatorName}</p>
        </div>
      </Link>
      {liked !== undefined && <CardLikeToggle characterId={c.id} initialLiked={liked} className="absolute right-1.5 top-1.5" />}
    </div>
  );
}

/** 관계 장르 표시 (BL 하늘색·HL 분홍) */
export function PairingBadge({ label, className }: { label: "BL" | "HL"; className?: string }) {
  return (
    <span
      className={cn(
        "flex h-4 shrink-0 items-center rounded px-1 text-[10px] font-bold leading-none",
        label === "BL" ? "bg-sky-500/15 text-sky-300" : "bg-rose-500/15 text-rose-300",
        className,
      )}
    >
      {label}
    </span>
  );
}

function Badge({ className, children }: { className?: string; children: string }) {
  return <span className={cn("flex h-5 items-center rounded-md px-1.5 text-[10px] font-bold text-white", className)}>{children}</span>;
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
