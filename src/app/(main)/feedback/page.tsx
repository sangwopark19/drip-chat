import { Suspense } from "react";
import Link from "next/link";
import { ArrowUpRight, ChevronLeft, ChevronRight, PenLine } from "lucide-react";
import { EmptyState } from "@/components/discover/section";
import { FeedbackList } from "@/components/feedback/board";
import { PageHeader } from "@/components/layout/page-header";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { shippedThreadIds } from "@/lib/dev-notes/data";
import { listFeedback } from "@/lib/feedback/data";
import { DISCORD_INVITE } from "@/lib/feedback/options";
import { parsePage } from "@/lib/queries/admin";
import { getCurrentUser } from "@/lib/session";

const textLink = "inline-flex min-h-11 items-center gap-0.5 text-sub font-semibold text-muted-foreground transition-colors hover:text-foreground";

/** 피드백함: 쓰기 → 내 피드백 → 다른 창구(디스코드·개발자 노트) 순서다. */
export default function FeedbackPage({ searchParams }: PageProps<"/feedback">) {
  return <>
    <PageHeader
      title="피드백함"
      description="작성자와 운영팀만 대화를 볼 수 있어요."
      action={<Button asChild size="lg" className="px-4"><Link href="/feedback/new"><PenLine aria-hidden />피드백 쓰기</Link></Button>}
    />
    <section aria-labelledby="my-feedback-heading" className="mt-2 flex flex-col gap-3">
      <h2 id="my-feedback-heading" className="text-title">내 피드백</h2>
      <Suspense fallback={<Skeleton className="h-36 rounded-card" />}><MyFeedback searchParams={searchParams} /></Suspense>
    </section>
    <nav aria-label="다른 소식과 의견" className="flex flex-wrap gap-x-6 border-t border-border/60 pt-2">
      <a href={DISCORD_INVITE} target="_blank" rel="noopener noreferrer" className={textLink}>
        아른 디스코드<ArrowUpRight aria-hidden className="size-4" /><span className="sr-only">새 탭에서 열기</span>
      </a>
      <Link href="/dev-notes" className={textLink}>개발자 노트<ChevronRight aria-hidden className="size-4" /></Link>
    </nav>
  </>;
}

async function MyFeedback({ searchParams }: Pick<PageProps<"/feedback">, "searchParams">) {
  const [me, sp] = await Promise.all([getCurrentUser(), searchParams]);
  if (!me) return <EmptyState title="로그인하면 내 피드백을 볼 수 있어요" action={
    <Button asChild size="lg" variant="outline"><Link href="/login?next=%2Ffeedback">로그인하기</Link></Button>
  } />;
  const page = parsePage(sp.page);
  const { items, hasNext } = await listFeedback(me, "mine", page);
  const shipped = await shippedThreadIds(items.map((row) => row.id));
  return <>
    {items.length ? <FeedbackList rows={items} shipped={new Set(shipped.keys())} /> :
      <EmptyState title={page === 1 ? "아직 남긴 피드백이 없어요" : "이 페이지에 피드백이 없어요"} />}
    {(page > 1 || hasNext) && <div className="flex items-center justify-center gap-3">
      {page > 1 && <Button asChild size="lg" variant="outline"><Link prefetch={false} href={`/feedback?page=${page - 1}`}><ChevronLeft aria-hidden />이전</Link></Button>}
      <span className="text-sub tabular-nums text-muted-foreground">{page}쪽</span>
      {hasNext && <Button asChild size="lg" variant="outline"><Link prefetch={false} href={`/feedback?page=${page + 1}`}>다음<ChevronRight aria-hidden /></Link></Button>}
    </div>}
  </>;
}
