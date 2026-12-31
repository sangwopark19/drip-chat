import { Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { PageFrame, PageHeader } from "@/components/layout/page-header";
import { MarkNoticesSeen } from "@/components/notifications/mark-notices-seen";
import { NOTICE_CARD, NoticeMeta } from "@/components/notifications/notice-list";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { hasUnreadNotice } from "@/lib/notifications";
import { getNotice } from "@/lib/queries/notifications";
import { getCurrentUser } from "@/lib/session";
import { cn } from "@/lib/utils";

/* 공지 상세. 머리에 제목과 분류 · 날짜, 카드에 본문을 둔다. */

export async function generateMetadata({ params }: PageProps<"/notices/[id]">): Promise<Metadata> {
  const { id } = await params;
  const notice = await getNotice(id);
  return { title: notice ? notice.title : "공지사항" };
}

const back = { href: "/notices", label: "공지사항" };

export default function NoticePage({ params }: PageProps<"/notices/[id]">) {
  return (
    <PageFrame width="read" className="gap-4">
      <Suspense fallback={<NoticeSkeleton />}>
        <NoticeContent params={params} />
      </Suspense>
    </PageFrame>
  );
}

async function NoticeContent({ params }: { params: PageProps<"/notices/[id]">["params"] }) {
  const { id } = await params;
  const [notice, me] = await Promise.all([getNotice(id), getCurrentUser()]);
  if (!notice) notFound();
  const newNotice = me ? await hasUnreadNotice(me.lastNoticeReadAt) : false;
  return (
    <>
      {newNotice && <MarkNoticesSeen />}
      <PageHeader
        back={back}
        title={<span className="[overflow-wrap:anywhere]">{notice.title}</span>}
        description={<NoticeMeta category={notice.category} pinned={notice.pinned} publishedAt={notice.publishedAt} />}
      />
      <article className={cn("rounded-card p-4 text-body leading-relaxed break-words whitespace-pre-wrap text-foreground/90 sm:p-5", NOTICE_CARD)}>{notice.body}</article>
      <Button asChild variant="outline" size="lg">
        <Link href="/notices">목록으로</Link>
      </Button>
    </>
  );
}

function NoticeSkeleton() {
  return (
    <>
      <PageHeader back={back} title={<Skeleton className="h-7 w-56" />} description={<span className="inline-block h-4 w-28 animate-pulse rounded-md bg-muted align-middle" />} />
      <Skeleton className="h-72 w-full rounded-card" />
    </>
  );
}
