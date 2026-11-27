import { Suspense } from "react";
import type { Metadata } from "next";
import { FeedbackBack } from "@/components/feedback/board";
import { FeedbackComposer } from "@/components/feedback/composer";
import { Skeleton } from "@/components/ui/skeleton";
import { requireUser } from "@/lib/session";

export const metadata: Metadata = { title: "새 피드백" };

export default function NewFeedbackPage() {
  return <>
    <FeedbackBack />
    <header className="flex flex-col gap-1.5">
      <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">새 피드백</h1>
      <p className="text-sm leading-relaxed text-muted-foreground">운영팀에 전할 의견을 남겨 주세요. 답변이 오면 알림으로 알려 드려요.</p>
    </header>
    <Suspense fallback={<Skeleton className="h-96 rounded-2xl" />}><NewFeedbackForm /></Suspense>
  </>;
}

async function NewFeedbackForm() {
  await requireUser("/feedback/new");
  return <FeedbackComposer mode="new" />;
}
