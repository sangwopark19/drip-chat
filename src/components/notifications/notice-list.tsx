import Link from "next/link";
import { Gift, Megaphone, Pin, Scale, Sparkles, type LucideIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { formatDate, isNew } from "@/lib/format";
import { notificationGroupLabel, notificationGroupOf, type NotificationGroupKey } from "@/lib/notification-groups";
import { cn } from "@/lib/utils";
import { noticeCategory } from "./constants";

/*
 * 공지 목록 (/notices, 알림 화면 '공지' 탭). 알림 화면과 같은 결로 고정 · 오늘 · 어제 · 이번 주 · 이전 묶음마다 흰 카드 하나를 두고,
 * 분류는 회색 동그라미 아이콘과 날짜 앞 글자로 보인다. 강조색은 새 공지 점에만 쓴다.
 */

/** 흰 카드 바탕 (홈·마이페이지·알림 목록과 같은 값) */
export const NOTICE_CARD = "border border-border/60 bg-card shadow-[0_2px_12px_rgb(0_0_0/0.04)]";

const CATEGORY_ICON: Record<string, LucideIcon> = { notice: Megaphone, update: Sparkles, event: Gift, policy: Scale };

export type NoticeListItem = { id: string; category: string; title: string; pinned: boolean; publishedAt: Date };

/** 분류 · 날짜 줄 (목록과 상세가 함께 쓴다). 고정 공지는 핀을 붙인다. */
export function NoticeMeta({ category, pinned, publishedAt, className }: { category: string; pinned: boolean; publishedAt: Date; className?: string }) {
  return (
    <span className={cn("inline-flex flex-wrap items-center gap-x-1 text-[11px] text-muted-foreground", className)}>
      {pinned && <Pin className="size-3 shrink-0 fill-current" aria-label="고정" />}
      <span>{noticeCategory(category).label}</span>
      <span aria-hidden>·</span>
      <time dateTime={publishedAt.toISOString()}>{formatDate(publishedAt)}</time>
    </span>
  );
}

type GroupKey = "pinned" | NotificationGroupKey;

/** 고정 공지가 먼저 오도록 정렬된 목록을 순서를 지킨 채 묶는다. 날짜 묶음은 서울 날짜 기준 (lib/notification-groups.ts). */
function groupNotices(items: NoticeListItem[], now: Date) {
  const groups: { key: GroupKey; label: string; items: NoticeListItem[] }[] = [];
  for (const n of items) {
    const key: GroupKey = n.pinned ? "pinned" : notificationGroupOf(n.publishedAt, now);
    const last = groups.at(-1);
    if (last?.key === key) last.items.push(n);
    else groups.push({ key, label: key === "pinned" ? "고정" : notificationGroupLabel(key), items: [n] });
  }
  return groups;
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
  // 묶음은 서버에서 정한다. 이 목록은 listNotices(connection()을 먼저 부른다) 뒤에만 그려진다.
  const now = new Date();
  return (
    <div className="flex flex-col gap-5">
      {groupNotices(items, now).map((g) => (
        <section key={g.key} aria-labelledby={`notice-group-${g.key}`} className="flex flex-col gap-2">
          <h2 id={`notice-group-${g.key}`} className="px-1 font-serif text-[15px] font-semibold tracking-tight lg:text-base">
            {g.label}
          </h2>
          <ul className={cn("flex flex-col overflow-hidden rounded-3xl", NOTICE_CARD)}>
            {g.items.map((n) => {
              const fresh = lastReadAt === undefined ? false : lastReadAt ? n.publishedAt > lastReadAt : isNew(n.publishedAt);
              const Icon = CATEGORY_ICON[n.category] ?? Megaphone;
              return (
                <li key={n.id} className="border-b border-border/60 last:border-b-0">
                  <Link href={`/notices/${n.id}`} className="flex items-start gap-3 px-4 py-3.5 transition-colors hover:bg-muted/40 sm:px-5">
                    <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-muted text-foreground/60">
                      <Icon aria-hidden className="size-[18px]" />
                    </span>
                    <span className="flex min-w-0 flex-1 flex-col gap-1 pt-0.5">
                      <span className={cn("line-clamp-2 break-keep text-sm leading-snug [overflow-wrap:anywhere]", fresh ? "font-semibold" : "font-medium text-foreground/85")}>
                        {n.title}
                      </span>
                      <NoticeMeta category={n.category} pinned={n.pinned} publishedAt={n.publishedAt} />
                    </span>
                    {fresh && (
                      <span className="mt-2 size-2 shrink-0 rounded-full bg-primary">
                        <span className="sr-only">새 공지</span>
                      </span>
                    )}
                  </Link>
                </li>
              );
            })}
          </ul>
        </section>
      ))}
      {hasMore && (
        <Button asChild variant="outline" className="h-10 rounded-full bg-card">
          <Link href={moreHref} scroll={false}>
            더 보기
          </Link>
        </Button>
      )}
    </div>
  );
}
