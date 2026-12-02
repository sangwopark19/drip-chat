import { Suspense } from "react";
import Image from "next/image";
import Link from "next/link";
import { LockKeyhole, PenLine } from "lucide-react";
import { Pager } from "@/components/admin/ui";
import { DevNotesLinkCard } from "@/components/dev-notes/dev-notes";
import { DiscordCard, FeedbackEmpty, FeedbackList } from "@/components/feedback/board";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { shippedThreadIds } from "@/lib/dev-notes/data";
import { listFeedback } from "@/lib/feedback/data";
import { parsePage } from "@/lib/queries/admin";
import { getCurrentUser } from "@/lib/session";

export default function FeedbackPage({ searchParams }: PageProps<"/feedback">) {
  return <>
    <header className="grid grid-cols-[minmax(0,1fr)_clamp(4rem,21vw,7rem)] items-center gap-1 overflow-hidden rounded-3xl border border-primary/20 bg-card bg-linear-to-br from-card via-card to-primary/15 p-5 sm:grid-cols-[minmax(0,1fr)_12rem] sm:gap-5 sm:px-8 sm:py-7">
      <div className="flex flex-col items-start">
        <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-primary"><LockKeyhole aria-hidden className="size-3.5" />비공개 게시판</span>
        <h1 className="mt-2 text-3xl font-bold tracking-tight sm:text-4xl">피드백함</h1>
        <p className="mt-2 break-keep text-sm leading-relaxed text-foreground/75">채팅이나 캐릭터 제작 중 떠오른 의견을 들려주세요.<br className="hidden sm:block" /> 작성자와 운영팀만 대화를 볼 수 있어요.</p>
        <Button asChild size="lg" className="mt-4 h-11 rounded-xl px-4 font-semibold text-background"><Link href="/feedback/new"><PenLine aria-hidden />피드백 쓰기</Link></Button>
      </div>
      <Image src="/images/feedback/envelope.webp" width={540} height={489} sizes="(min-width: 640px) 192px, 21vw" loading="eager" alt="" className="w-full drop-shadow-xl" />
    </header>
    <DiscordCard />
    <DevNotesLinkCard />
    <section aria-labelledby="my-feedback-heading" className="mt-2 flex flex-col gap-3">
      <h2 id="my-feedback-heading" className="text-lg font-bold tracking-tight">내 피드백</h2>
      <Suspense fallback={<Skeleton className="h-36 rounded-2xl" />}><MyFeedback searchParams={searchParams} /></Suspense>
    </section>
  </>;
}

async function MyFeedback({ searchParams }: Pick<PageProps<"/feedback">, "searchParams">) {
  const [me, sp] = await Promise.all([getCurrentUser(), searchParams]);
  if (!me) return <FeedbackEmpty title="로그인하면 내 피드백을 볼 수 있어요">
    <Link href="/login?next=%2Ffeedback" className="inline-flex min-h-9 items-center font-semibold text-primary hover:underline">로그인하기</Link>
  </FeedbackEmpty>;
  const page = parsePage(sp.page);
  const { items, hasNext } = await listFeedback(me, "mine", page);
  const shipped = await shippedThreadIds(items.map((row) => row.id));
  return <>
    {items.length ? <FeedbackList rows={items} shipped={new Set(shipped.keys())} /> :
      <FeedbackEmpty title={page === 1 ? "아직 남긴 피드백이 없어요" : "이 페이지에 피드백이 없어요"}>
        {page === 1 && "첫 의견을 보내면 이곳에서 운영팀 답변을 확인할 수 있어요."}
      </FeedbackEmpty>}
    <Pager page={page} hasNext={hasNext} href={(p) => `/feedback?page=${p}`} />
  </>;
}
