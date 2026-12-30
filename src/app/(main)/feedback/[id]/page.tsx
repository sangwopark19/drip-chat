import { Suspense } from "react";
import { FeedbackConversation } from "@/components/feedback/conversation";
import { Skeleton } from "@/components/ui/skeleton";

export default function FeedbackDetailPage({ params }: PageProps<"/feedback/[id]">) {
  return <Suspense fallback={<Skeleton className="h-72 rounded-card" />}><FeedbackConversation params={params} view="mine" /></Suspense>;
}
