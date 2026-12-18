import { Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ChevronLeft } from "lucide-react";
import { MarkNoticesSeen } from "@/components/notifications/mark-notices-seen";
import { NOTICE_CARD, NoticeMeta } from "@/components/notifications/notice-list";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { homeSerif } from "@/lib/fonts";
import { hasUnreadNotice } from "@/lib/notifications";
import { getNotice } from "@/lib/queries/notifications";
import { getCurrentUser } from "@/lib/session";
import { cn } from "@/lib/utils";

/* 공지 상세. 흰 카드 안에 분류 · 날짜, 명조 제목, 선, 본문을 둔다. */

export async function generateMetadata({ params }: PageProps<"/notices/[id]">): Promise<Metadata> {
  const { id } = await params;
  const notice = await getNotice(id);
  return { title: notice ? notice.title : "공지사항" };
}

export default function NoticePage({ params }: PageProps<"/notices/[id]">) {
  return (
    <div className={cn(homeSerif.variable, "mx-auto flex w-full max-w-2xl flex-col gap-4 px-[var(--catalog-gutter)] py-6 sm:py-8")}>
      <Link href="/notices" className="-my-3 flex w-fit items-center gap-0.5 px-1 py-3 text-xs text-muted-foreground hover:text-foreground">
        <ChevronLeft className="size-3.5" /> 공지사항
      </Link>
      <Suspense fallback={<NoticeSkeleton />}>
        <NoticeContent params={params} />
      </Suspense>
    </div>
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
      <article className={cn("flex flex-col rounded-2xl px-5 py-6 sm:px-8 sm:py-8", NOTICE_CARD)}>
        <header className="flex flex-col gap-2 border-b border-border/60 pb-5">
          <NoticeMeta category={notice.category} pinned={notice.pinned} publishedAt={notice.publishedAt} className="text-xs" />
          <h1 className="break-keep font-serif text-xl font-semibold leading-snug tracking-tight [overflow-wrap:anywhere] sm:text-2xl">{notice.title}</h1>
        </header>
        <div className="whitespace-pre-wrap break-words pt-5 text-[15px] leading-relaxed text-foreground/90">{notice.body}</div>
      </article>
      <Button asChild variant="outline" className="h-10 rounded-full bg-card">
        <Link href="/notices">목록으로</Link>
      </Button>
    </>
  );
}

function NoticeSkeleton() {
  return (
    <div className={cn("flex flex-col gap-3 rounded-2xl px-5 py-6 sm:px-8 sm:py-8", NOTICE_CARD)}>
      <Skeleton className="h-4 w-28" />
      <Skeleton className="h-7 w-3/4" />
      <Skeleton className="mt-4 h-56 w-full rounded-2xl" />
    </div>
  );
}
