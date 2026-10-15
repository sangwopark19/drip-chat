import { Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ChevronLeft, Pin } from "lucide-react";
import { MarkNoticesSeen } from "@/components/notifications/mark-notices-seen";
import { NoticeCategoryBadge } from "@/components/notifications/notice-list";
import { Skeleton } from "@/components/ui/skeleton";
import { formatDate } from "@/lib/format";
import { hasUnreadNotice } from "@/lib/notifications";
import { getNotice } from "@/lib/queries/notifications";
import { getCurrentUser } from "@/lib/session";

export async function generateMetadata({ params }: PageProps<"/notices/[id]">): Promise<Metadata> {
  const { id } = await params;
  const notice = await getNotice(id);
  return { title: notice ? notice.title : "공지사항" };
}

export default function NoticePage({ params }: PageProps<"/notices/[id]">) {
  return (
    <div className="mx-auto flex w-full max-w-2xl flex-col gap-5 px-4 py-6 sm:px-6 sm:py-8">
      <Link href="/notices" className="flex w-fit items-center gap-0.5 text-xs text-muted-foreground hover:text-foreground">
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
    <article className="flex flex-col gap-5">
      {newNotice && <MarkNoticesSeen />}
      <header className="flex flex-col gap-2.5 border-b border-border/70 pb-5">
        <div className="flex items-center gap-1.5">
          {notice.pinned && <Pin className="size-3.5 fill-current text-primary" aria-label="고정" />}
          <NoticeCategoryBadge category={notice.category} />
        </div>
        <h1 className="text-xl font-bold leading-snug">{notice.title}</h1>
        <p className="text-xs text-muted-foreground">{formatDate(notice.publishedAt)}</p>
      </header>
      <div className="whitespace-pre-wrap break-words text-[15px] leading-relaxed text-foreground/90">{notice.body}</div>
      <Link
        href="/notices"
        className="mt-4 flex h-10 items-center justify-center rounded-xl border text-sm font-medium hover:bg-muted"
      >
        목록으로
      </Link>
    </article>
  );
}

function NoticeSkeleton() {
  return (
    <div className="flex flex-col gap-4">
      <Skeleton className="h-5 w-16 rounded-md" />
      <Skeleton className="h-7 w-3/4" />
      <Skeleton className="h-4 w-24" />
      <Skeleton className="h-64 w-full rounded-2xl" />
    </div>
  );
}
