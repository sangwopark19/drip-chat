import { Suspense, type ReactNode } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { Settings } from "lucide-react";
import { MarkNoticesSeen } from "@/components/notifications/mark-notices-seen";
import { NotificationCenter } from "@/components/notifications/notification-center";
import { NoticeList } from "@/components/notifications/notice-list";
import { NOTIFICATION_FILTERS, parseNotificationFilter } from "@/components/notifications/constants";
import { Skeleton } from "@/components/ui/skeleton";
import { homeSerif } from "@/lib/fonts";
import { notificationGroupOf } from "@/lib/notification-groups";
import { hasUnreadNotice } from "@/lib/notifications";
import { countUnreadNotifications, listNotices, listNotifications } from "@/lib/queries/notifications";
import { requireUser } from "@/lib/session";
import { cn } from "@/lib/utils";

export const metadata: Metadata = { title: "알림" };

/*
 * 알림 화면. 홈·마이페이지와 같은 결로 흰 카드·얇은 테두리를 쓰고, 강조색은 안 읽은 표시(점·개수)에만 쓴다.
 * '내 알림'은 서울 날짜로 오늘·어제·이번 주·이전 묶음을 나눠 보인다 (lib/notification-groups.ts). 묶음 제목은 명조.
 */

const PAGE_SIZE = 20;
const MAX_LIMIT = 200;

const EMPTY_TEXT: Record<string, string> = {
  all: "팔로우·좋아요·댓글 같은 소식이 생기면 이곳에 모여요.",
  creator: "팔로우한 제작자가 새 캐릭터를 공개하면 알려 드려요.",
  reaction: "내 캐릭터에 좋아요·댓글·후원이 생기면 알려 드려요.",
  reward: "배지를 받거나 보상이 지급되면 알려 드려요.",
  system: "결제나 계정 관련 안내가 생기면 알려 드려요.",
};

type SearchParams = PageProps<"/notifications">["searchParams"];

export default function NotificationsPage({ searchParams }: PageProps<"/notifications">) {
  return (
    <div className={cn(homeSerif.variable, "mx-auto flex w-full max-w-2xl flex-col gap-5 px-[var(--catalog-gutter)] py-6 sm:py-8")}>
      <div className="flex items-center justify-between gap-3">
        <h1 className="text-2xl font-bold tracking-tight lg:text-3xl">알림</h1>
        <Link
          href="/settings/notifications"
          className="-my-3 flex items-center gap-1 py-3 text-xs text-muted-foreground hover:text-foreground"
        >
          <Settings className="size-3.5" /> 알림 설정
        </Link>
      </div>
      <Suspense fallback={<NotificationsSkeleton />}>
        <NotificationsContent searchParams={searchParams} />
      </Suspense>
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

  return (
    <>
      <nav className="grid grid-cols-2 gap-1 rounded-full bg-muted p-1 text-sm" aria-label="알림 종류">
        <TabLink href="/notifications" active={tab === "mine"}>
          내 알림
          {unread > 0 && (
            <span className="rounded-full bg-primary px-1.5 text-[10px] font-bold leading-4 text-primary-foreground tabular-nums">
              {unread > 99 ? "99+" : unread}
            </span>
          )}
        </TabLink>
        <TabLink href="/notifications?tab=notice" active={tab === "notice"}>
          공지
          {newNotice && <span className="size-1.5 rounded-full bg-primary" aria-label="새 공지" />}
        </TabLink>
      </nav>

      {tab === "mine" ? (
        <MineTab userId={me.id} filter={filter} limit={limit} />
      ) : (
        <>
          {newNotice && <MarkNoticesSeen />}
          <NoticeTab limit={limit} lastReadAt={me.lastNoticeReadAt} />
        </>
      )}
    </>
  );
}

async function MineTab({
  userId,
  filter,
  limit,
}: {
  userId: string;
  filter: ReturnType<typeof parseNotificationFilter>;
  limit: number;
}) {
  const { items, hasMore } = await listNotifications(userId, filter, limit);
  // 묶음은 서버에서 정한다 (클라이언트가 다시 계산하면 자정 무렵 서버 HTML과 어긋날 수 있다). listNotifications가 connection()을 먼저 부른다.
  const now = new Date();
  const qs = (extra: Record<string, string>) => {
    const p = new URLSearchParams({ ...(filter !== "all" ? { filter } : {}), ...extra });
    const s = p.toString();
    return s ? `/notifications?${s}` : "/notifications";
  };
  return (
    <>
      <div
        className="-mx-4 flex gap-1.5 overflow-x-auto px-4 scrollbar-none sm:mx-0 sm:px-0"
        role="tablist"
        aria-label="알림 유형"
      >
        {NOTIFICATION_FILTERS.map((f) => (
          <Link
            key={f.value}
            href={f.value === "all" ? "/notifications" : `/notifications?filter=${f.value}`}
            role="tab"
            aria-selected={filter === f.value}
            className={cn(
              "flex h-8 shrink-0 items-center rounded-full border px-3.5 text-[13px] font-medium transition-colors",
              filter === f.value
                ? "border-transparent bg-foreground text-background"
                : "border-border/70 bg-card text-muted-foreground hover:text-foreground",
            )}
          >
            {f.label}
          </Link>
        ))}
      </div>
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
        hasMore={hasMore}
        moreHref={qs({ limit: String(Math.min(limit + PAGE_SIZE, MAX_LIMIT)) })}
        emptyText={EMPTY_TEXT[filter] ?? EMPTY_TEXT.all}
      />
    </>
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

function TabLink({ href, active, children }: { href: string; active: boolean; children: ReactNode }) {
  return (
    <Link
      href={href}
      aria-current={active ? "page" : undefined}
      className={cn(
        "flex h-9 items-center justify-center gap-1.5 rounded-full font-medium text-muted-foreground transition-colors",
        active ? "bg-background text-foreground shadow-sm" : "hover:text-foreground",
      )}
    >
      {children}
    </Link>
  );
}

function NotificationsSkeleton() {
  return (
    <div className="flex flex-col gap-4">
      <Skeleton className="h-11 w-full rounded-full" />
      <div className="flex gap-1.5">
        {Array.from({ length: 5 }, (_, i) => (
          <Skeleton key={i} className="h-8 w-14 rounded-full" />
        ))}
      </div>
      <Skeleton className="h-80 w-full rounded-2xl" />
    </div>
  );
}
