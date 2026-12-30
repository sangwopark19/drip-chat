import { Suspense, type ReactNode } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { Settings } from "lucide-react";
import { EmptyState } from "@/components/discover/section";
import { TabScroller } from "@/components/layout/tab-scroller";
import { MarkNoticesSeen } from "@/components/notifications/mark-notices-seen";
import { NotificationCenter } from "@/components/notifications/notification-center";
import { NoticeList } from "@/components/notifications/notice-list";
import { NOTIFICATION_FILTERS, parseNotificationFilter, type NotificationFilter } from "@/components/notifications/constants";
import { Button } from "@/components/ui/button";
import { Chip } from "@/components/ui/chip";
import { Skeleton } from "@/components/ui/skeleton";
import { notificationGroupOf } from "@/lib/notification-groups";
import { hasUnreadNotice } from "@/lib/notifications";
import { countUnreadNotifications, listNotices, listNotifications } from "@/lib/queries/notifications";
import { requireUser } from "@/lib/session";

export const metadata: Metadata = { title: "알림" };

/*
 * 알림 화면. 종류 고르기 한 줄(전체·공지·소식·반응·보상·계정)과 그 오른쪽 메뉴(전체 읽음·편집), 아래 목록뿐이다.
 * 강조색은 안 읽은 표시(점·개수)에만 쓴다. 알림은 서울 날짜로 오늘·어제·이번 주·이전 묶음을 나눠 보인다 (lib/notification-groups.ts).
 */

const PAGE_SIZE = 20;
const MAX_LIMIT = 200;

type SearchParams = PageProps<"/notifications">["searchParams"];

export default function NotificationsPage({ searchParams }: PageProps<"/notifications">) {
  return (
    <div className="catalog-width pt-4 pb-16 lg:pt-6">
      <div className="flex max-w-3xl flex-col gap-3">
        <div className="flex min-h-11 items-center justify-between gap-3">
          <h1 className="text-page font-bold">알림</h1>
          <Button asChild variant="ghost" size="icon-lg" className="-mr-2.5 text-muted-foreground">
            <Link href="/settings/notifications" aria-label="알림 설정" title="알림 설정"><Settings aria-hidden /></Link>
          </Button>
        </div>
        <Suspense fallback={<NotificationsSkeleton />}>
          <NotificationsContent searchParams={searchParams} />
        </Suspense>
      </div>
    </div>
  );
}

function pick(v: string | string[] | undefined) {
  return Array.isArray(v) ? v[0] : v;
}

function clampLimit(v: string | undefined) {
  const n = Math.floor(Number(v));
  return Number.isFinite(n) ? Math.min(Math.max(n, PAGE_SIZE), MAX_LIMIT) : PAGE_SIZE;
}

async function NotificationsContent({ searchParams }: { searchParams: SearchParams }) {
  const me = await requireUser("/notifications");
  const sp = await searchParams;
  const tab = pick(sp.tab) === "notice" ? "notice" : "mine";
  const filter = parseNotificationFilter(sp.filter);
  const limit = clampLimit(pick(sp.limit));

  const [unread, newNotice] = await Promise.all([countUnreadNotifications(me.id), hasUnreadNotice(me.lastNoticeReadAt)]);

  // 공지는 새 공지 점이 접히지 않도록 '전체' 바로 뒤에 둔다.
  const [all, ...types] = NOTIFICATION_FILTERS;
  const chips = (
    <TabScroller active={tab === "notice" ? "notice" : filter} className="-ml-1 min-w-0 flex-1 pl-1">
      <nav aria-label="알림 종류" className="flex w-max gap-2">
        <Chip href="/notifications" selected={tab === "mine" && filter === "all"}>
          {all.label}
          {unread > 0 && (
            <span className="rounded-full bg-primary px-1.5 text-label leading-[1.125rem] font-bold text-primary-foreground tabular-nums">
              <span className="sr-only">안 읽음 </span>{unread > 99 ? "99+" : unread}
            </span>
          )}
        </Chip>
        <Chip href="/notifications?tab=notice" selected={tab === "notice"}>
          공지
          {newNotice && <span className="size-1.5 rounded-full bg-primary"><span className="sr-only">새 공지</span></span>}
        </Chip>
        {types.map((f) => (
          <Chip key={f.value} href={`/notifications?filter=${f.value}`} selected={tab === "mine" && filter === f.value}>{f.label}</Chip>
        ))}
      </nav>
    </TabScroller>
  );

  if (tab === "mine") return <MineTab userId={me.id} filter={filter} limit={limit} chips={chips} unread={unread} />;
  return (
    <>
      <div className="flex">{chips}</div>
      {newNotice && <MarkNoticesSeen />}
      <NoticeTab limit={limit} lastReadAt={me.lastNoticeReadAt} />
    </>
  );
}

async function MineTab({ userId, filter, limit, chips, unread }: {
  userId: string;
  filter: NotificationFilter;
  limit: number;
  chips: ReactNode;
  unread: number;
}) {
  const { items, hasMore } = await listNotifications(userId, filter, limit);
  // 묶음은 서버에서 정한다 (클라이언트가 다시 계산하면 자정 무렵 서버 HTML과 어긋날 수 있다). listNotifications가 connection()을 먼저 부른다.
  const now = new Date();
  const more = new URLSearchParams({ ...(filter !== "all" ? { filter } : {}), limit: String(Math.min(limit + PAGE_SIZE, MAX_LIMIT)) });
  const label = NOTIFICATION_FILTERS.find((f) => f.value === filter)?.label;
  return (
    <NotificationCenter
      key={filter}
      items={items.map((n) => ({
        id: n.id,
        type: n.type,
        title: n.title,
        body: n.body,
        href: n.href,
        imageUrl: n.imageUrl,
        read: n.readAt !== null,
        createdAt: n.createdAt.toISOString(),
        group: notificationGroupOf(n.createdAt, now),
      }))}
      chips={chips}
      unread={unread}
      hasMore={hasMore}
      moreHref={`/notifications?${more}`}
      empty={<EmptyState title={filter === "all" ? "아직 받은 알림이 없어요" : `${label} 알림이 없어요`} />}
    />
  );
}

async function NoticeTab({ limit, lastReadAt }: { limit: number; lastReadAt: Date | null }) {
  const { items, hasMore } = await listNotices(limit);
  return (
    <NoticeList
      items={items}
      hasMore={hasMore}
      moreHref={`/notifications?tab=notice&limit=${Math.min(limit + PAGE_SIZE, MAX_LIMIT)}`}
      lastReadAt={lastReadAt}
    />
  );
}

function NotificationsSkeleton() {
  return (
    <div aria-busy className="flex flex-col gap-3">
      <div className="flex h-11 items-center gap-2 overflow-hidden">
        {Array.from({ length: 6 }, (_, i) => (
          <Skeleton key={i} className="h-9 w-14 shrink-0 rounded-full" />
        ))}
      </div>
      <Skeleton className="h-80 w-full rounded-card" />
    </div>
  );
}
