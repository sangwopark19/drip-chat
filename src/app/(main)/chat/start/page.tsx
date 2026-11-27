import { Suspense } from "react";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { readChatStart } from "@/lib/chat/start-intent";
import { requireUser } from "@/lib/session";
import { ResumeChat } from "./resume-chat";

export const metadata = { title: "대화 시작", robots: { index: false } };

export default function ChatStartPage({ searchParams }: PageProps<"/chat/start">) {
  return <Suspense fallback={<p role="status" className="p-6">선택한 장면을 열고 있어요.</p>}><Start searchParams={searchParams} /></Suspense>;
}

async function Start({ searchParams }: Pick<PageProps<"/chat/start">, "searchParams">) {
  const { ticket } = await searchParams;
  const selection = await readChatStart(ticket);
  if (!selection) return (
    <section className="mx-auto flex max-w-sm flex-col gap-4 p-6">
      <h1 className="text-lg font-semibold">대화 시작 링크가 만료됐어요</h1>
      <Button asChild><Link href="/">작품 다시 고르기</Link></Button>
    </section>
  );
  await requireUser(`/chat/start?ticket=${ticket}`);
  return <ResumeChat {...selection} />;
}
