import { Suspense } from "react";
import Link from "next/link";
import { PageFrame } from "@/components/layout/page-header";
import { ResultBody } from "@/components/store/payment-result";
import { Button } from "@/components/ui/button";
import { readChatStart } from "@/lib/chat/start-intent";
import { requireUser } from "@/lib/session";
import { ResumeChat } from "./resume-chat";

export const metadata = { title: "대화 시작", robots: { index: false } };

export default function ChatStartPage({ searchParams }: PageProps<"/chat/start">) {
  return (
    <PageFrame width="read">
      <Suspense fallback={<p role="status">선택한 장면을 열고 있어요.</p>}><Start searchParams={searchParams} /></Suspense>
    </PageFrame>
  );
}

async function Start({ searchParams }: Pick<PageProps<"/chat/start">, "searchParams">) {
  const { ticket } = await searchParams;
  const selection = await readChatStart(ticket);
  if (!selection) return (
    <ResultBody
      title="대화 시작 링크가 만료됐어요"
      actions={<Button asChild size="cta" className="sm:flex-1"><Link href="/">작품 다시 고르기</Link></Button>}
    />
  );
  await requireUser(`/chat/start?ticket=${ticket}`);
  return <ResumeChat {...selection} />;
}
