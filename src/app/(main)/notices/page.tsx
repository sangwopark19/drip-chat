import { Suspense } from "react";
import type { Metadata } from "next";
import { MarkNoticesSeen } from "@/components/notifications/mark-notices-seen";
import { NoticeList } from "@/components/notifications/notice-list";
import { Skeleton } from "@/components/ui/skeleton";
import { homeSerif } from "@/lib/fonts";
import { hasUnreadNotice } from "@/lib/notifications";
import { listNotices } from "@/lib/queries/notifications";
import { getCurrentUser } from "@/lib/session";
import { cn } from "@/lib/utils";

export const metadata: Metadata = { title: "공지사항" };

/* 공지사항. 알림 화면과 같은 결로 고정 · 오늘 · 어제 · 이번 주 · 이전 묶음(명조 제목)마다 흰 카드를 둔다 (notice-list.tsx). */

const PAGE_SIZE = 20;
const MAX_LIMIT = 200;

export default function NoticesPage({ searchParams }: PageProps<"/notices">) {
  return (
    <div className={cn(homeSerif.variable, "mx-auto flex w-full max-w-2xl flex-col gap-5 px-[var(--catalog-gutter)] py-6 sm:py-8")}>
      <div className="flex flex-col gap-1">
        <h1 className="text-2xl font-bold tracking-tight lg:text-3xl">공지사항</h1>
        <p className="text-sm text-muted-foreground">서비스 소식과 이벤트, 정책 변경을 알려 드려요.</p>
      </div>
      <Suspense fallback={<NoticesSkeleton />}>
        <NoticesContent searchParams={searchParams} />
      </Suspense>
    </div>
  );
}

async function NoticesContent({ searchParams }: { searchParams: PageProps<"/notices">["searchParams"] }) {
  const sp = await searchParams;
  const raw = Math.floor(Number(Array.isArray(sp.limit) ? sp.limit[0] : sp.limit));
  const limit = Number.isFinite(raw) ? Math.min(Math.max(raw, PAGE_SIZE), MAX_LIMIT) : PAGE_SIZE;
  const me = await getCurrentUser();
  const [{ items, hasMore }, newNotice] = await Promise.all([
    listNotices(limit),
    me ? hasUnreadNotice(me.lastNoticeReadAt) : Promise.resolve(false),
  ]);
  return (
    <>
      {newNotice && <MarkNoticesSeen />}
      <NoticeList
        items={items}
        hasMore={hasMore}
        moreHref={`/notices?limit=${Math.min(limit + PAGE_SIZE, MAX_LIMIT)}`}
        lastReadAt={me ? me.lastNoticeReadAt : null}
      />
    </>
  );
}

function NoticesSkeleton() {
  return (
    <div className="flex flex-col gap-2">
      <Skeleton className="h-5 w-12" />
      <Skeleton className="h-80 w-full rounded-2xl" />
    </div>
  );
}
