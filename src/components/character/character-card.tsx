import Link from "next/link";
import { MessageCircle } from "lucide-react";
import type { CharacterCardData } from "@/lib/queries/characters";
import { compactNumber, isNew } from "@/lib/format";
import { cn } from "@/lib/utils";

export function CharacterCard({ c, rank, className }: { c: CharacterCardData; rank?: number; className?: string }) {
  return (
    <Link href={`/character/${c.id}`} className={cn("group flex min-w-0 flex-col gap-2", className)} prefetch={false}>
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
        <div className="absolute left-2 top-2 flex gap-1">
          {rank !== undefined && (
            <span className="flex h-6 min-w-6 items-center justify-center rounded-md bg-black/70 px-1.5 text-xs font-bold text-white">
              {rank}
            </span>
          )}
          {c.isOfficial && <span className="rounded-md bg-brand px-1.5 py-0.5 text-[10px] font-bold text-white">공식</span>}
          {c.isAdult && <span className="rounded-md bg-red-600 px-1.5 py-0.5 text-[10px] font-bold text-white">19</span>}
        </div>
        <span className="absolute bottom-2 right-2 flex items-center gap-1 rounded-md bg-black/55 px-1.5 py-0.5 text-[11px] font-medium text-white backdrop-blur">
          <MessageCircle className="size-3" />
          {compactNumber(c.chatCount)}
        </span>
      </div>
      <div className="flex min-w-0 flex-col gap-1 px-0.5">
        <p className="flex items-center gap-1 truncate text-sm font-semibold">
          {isNew(c.publishedAt) && (
            <span className="flex size-4 shrink-0 items-center justify-center rounded bg-primary text-[10px] font-bold text-white">N</span>
          )}
          <span className="truncate">{c.name}</span>
        </p>
        <p className="line-clamp-2 text-xs leading-relaxed text-muted-foreground">{c.description}</p>
        {c.tags.length > 0 && (
          <p className="truncate text-[11px] text-muted-foreground/80">{c.tags.slice(0, 4).map((t) => `#${t}`).join(" ")}</p>
        )}
        <p className="truncate text-[11px] text-muted-foreground/70">{c.creatorName}</p>
      </div>
    </Link>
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
