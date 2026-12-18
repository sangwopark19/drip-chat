import { homeSerif } from "@/lib/fonts";
import { Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ChevronLeft } from "lucide-react";
import { Skeleton } from "@/components/ui/skeleton";
import { WorldPrivacyBadge } from "@/components/worlds/world-privacy";
import { WorldEditorScreen } from "@/components/worlds/world-editor";
import { requireUser } from "@/lib/session";
import { getWorld } from "@/lib/worlds/store";

export const metadata: Metadata = { title: "세계관 수정" };

export default function EditWorldPage({ params }: PageProps<"/my/worlds/[id]">) {
  return (
    <div className={`${homeSerif.variable} mx-auto flex w-full max-w-4xl flex-col gap-5 px-4 py-6 sm:px-6 sm:py-8`}>
      <div className="flex flex-col gap-2">
        <Link href="/my/worlds" className="flex w-fit items-center gap-0.5 text-sm text-muted-foreground hover:text-foreground">
          <ChevronLeft className="size-4" /> 내 세계관
        </Link>
        <div className="flex flex-wrap items-center gap-2">
          <h1 className="font-serif text-2xl font-bold tracking-tight lg:text-[30px]">세계관 수정</h1>
          <WorldPrivacyBadge />
        </div>
      </div>
      <Suspense fallback={<Skeleton className="h-96 w-full rounded-2xl" />}>
        <EditWorld params={params} />
      </Suspense>
    </div>
  );
}

async function EditWorld({ params }: { params: PageProps<"/my/worlds/[id]">["params"] }) {
  const { id } = await params;
  const me = await requireUser(`/my/worlds/${id}`);
  // 만든 제작자만 고친다. 다른 사람에게는 있는지도 알려 주지 않는다(관리자도 이 화면에서는 남의 세계관을 고치지 않는다).
  const world = await getWorld(id, { id: me.id });
  if (!world) notFound();
  // 다른 세계관으로 옮기면 편집기를 새로 만든다(저장한 뒤의 새로 고침으로는 입력 중인 내용을 지우지 않는다).
  return <WorldEditorScreen key={world.id} world={world} />;
}
