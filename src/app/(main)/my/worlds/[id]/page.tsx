import { Suspense } from "react";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { PageFrame, PageHeader } from "@/components/layout/page-header";
import { Skeleton } from "@/components/ui/skeleton";
import { WorldPrivacyBadge } from "@/components/worlds/world-privacy";
import { WorldEditorScreen } from "@/components/worlds/world-editor";
import { requireUser } from "@/lib/session";
import { getWorld } from "@/lib/worlds/store";

export const metadata: Metadata = { title: "세계관 수정" };

export default function EditWorldPage({ params }: PageProps<"/my/worlds/[id]">) {
  return (
    <PageFrame width="read">
      <PageHeader title="세계관 수정" back={{ href: "/my/worlds", label: "내 세계관" }} action={<WorldPrivacyBadge />} />
      <Suspense fallback={<Skeleton className="h-96 w-full rounded-card" />}>
        <EditWorld params={params} />
      </Suspense>
    </PageFrame>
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
