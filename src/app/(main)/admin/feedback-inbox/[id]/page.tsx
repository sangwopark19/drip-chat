import { Suspense } from "react";
import type { Metadata } from "next";
import { FeedbackConversation } from "@/components/feedback/conversation";
import { Skeleton } from "@/components/ui/skeleton";

export const metadata: Metadata = { title: "피드백 답장", robots: { index: false, follow: false } };

export default function AdminFeedbackDetailPage({ params }: PageProps<"/admin/feedback-inbox/[id]">) {
  return <Suspense fallback={<Skeleton className="h-72 rounded-2xl" />}><FeedbackConversation params={params} view="inbox" /></Suspense>;
}
