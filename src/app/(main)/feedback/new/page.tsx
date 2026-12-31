import { Suspense } from "react";
import type { Metadata } from "next";
import { FeedbackComposer } from "@/components/feedback/composer";
import { PageHeader } from "@/components/layout/page-header";
import { Skeleton } from "@/components/ui/skeleton";
import { requireUser } from "@/lib/session";

export const metadata: Metadata = { title: "새 피드백" };

export default function NewFeedbackPage() {
  return <>
    <PageHeader title="새 피드백" back={{ href: "/feedback", label: "피드백함" }} description="답변이 오면 알림으로 알려 드려요." />
    <Suspense fallback={<Skeleton className="h-96 rounded-card" />}><NewFeedbackForm /></Suspense>
  </>;
}

async function NewFeedbackForm() {
  await requireUser("/feedback/new");
  return <FeedbackComposer mode="new" />;
}
