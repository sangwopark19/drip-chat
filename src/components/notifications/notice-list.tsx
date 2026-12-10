import Link from "next/link";
import { ChevronRight, Megaphone, Pin } from "lucide-react";
import { Button } from "@/components/ui/button";
import { formatDate, isNew } from "@/lib/format";
import { cn } from "@/lib/utils";
import { noticeCategory } from "./constants";

/** 흰 카드 바탕 (홈·마이페이지·알림 목록과 같은 값) */
const CARD = "border border-border/60 bg-card shadow-[0_2px_12px_rgb(0_0_0/0.04)]";

export type NoticeListItem = { id: string; category: string; title: string; pinned: boolean; publishedAt: Date };

export function NoticeCategoryBadge({ category, className }: { category: string; className?: string }) {
  const meta = noticeCategory(category);
  return (
    <span
      className={cn(
        "inline-flex h-5 shrink-0 items-center rounded-md px-1.5 text-[11px] font-semibold",
        meta.className,
        className,
      )}
    >
      {meta.label}
    </span>
  );
}

/** 공지 목록 (고정 공지가 먼저 오도록 정렬된 목록을 받는다) */
export function NoticeList({
  items,
  hasMore,
  moreHref,
  lastReadAt,
}: {
  items: NoticeListItem[];
  hasMore: boolean;
  moreHref: string;
  /** 이 시각 이후 공지에 '새 글' 점을 찍는다 (로그인하지 않았으면 7일 이내) */
  lastReadAt?: Date | null;
}) {
  if (items.length === 0) {
    return (
      <div className="flex flex-col items-center gap-3 rounded-3xl border border-dashed border-border/80 px-6 py-16 text-center">
        <span className="flex size-12 items-center justify-center rounded-full bg-muted text-foreground/60">
          <Megaphone className="size-6" />
        </span>
        <div className="flex flex-col gap-1">
          <p className="font-semibold">등록된 공지가 없어요</p>
          <p className="text-sm text-muted-foreground">새 소식이 생기면 이곳에서 알려 드릴게요.</p>
        </div>
      </div>
    );
  }
  return (
    <div className="flex flex-col gap-3">
      <ul className={cn("flex flex-col overflow-hidden rounded-3xl", CARD)}>
        {items.map((n) => {
          const fresh = lastReadAt === undefined ? false : lastReadAt ? n.publishedAt > lastReadAt : isNew(n.publishedAt);
          return (
            <li key={n.id} className="border-b border-border/60 last:border-b-0">
              <Link
                href={`/notices/${n.id}`}
                className={cn(
                  "flex items-center gap-3 px-4 py-3.5 transition-colors hover:bg-muted/40 sm:px-5",
                  n.pinned && "bg-primary/[0.04]",
                )}
              >
                <span className="flex min-w-0 flex-1 flex-col gap-1.5">
                  <span className="flex items-center gap-1.5">
                    {n.pinned && <Pin className="size-3.5 shrink-0 fill-current text-primary" aria-label="고정" />}
                    <NoticeCategoryBadge category={n.category} />
                    {fresh && <span className="size-1.5 shrink-0 rounded-full bg-primary" aria-label="새 공지" />}
                  </span>
                  <span className={cn("line-clamp-2 text-sm leading-snug", n.pinned && "font-semibold")}>{n.title}</span>
                  <span className="text-[11px] text-muted-foreground">{formatDate(n.publishedAt)}</span>
                </span>
                <ChevronRight className="size-4 shrink-0 text-muted-foreground" />
              </Link>
            </li>
          );
        })}
      </ul>
      {hasMore && (
        <Button asChild variant="outline" className="h-10 rounded-full">
          <Link href={moreHref} scroll={false}>
            더 보기
          </Link>
        </Button>
      )}
    </div>
  );
}
