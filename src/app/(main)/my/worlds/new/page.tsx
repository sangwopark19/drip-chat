import { Suspense } from "react";
import type { Metadata } from "next";
import { PageFrame, PageHeader } from "@/components/layout/page-header";
import { Skeleton } from "@/components/ui/skeleton";
import { WorldPrivacyBadge } from "@/components/worlds/world-privacy";
import { WorldEditorScreen } from "@/components/worlds/world-editor";
import { requireUser } from "@/lib/session";

export const metadata: Metadata = { title: "세계관 만들기" };

export default function NewWorldPage() {
  return (
    <PageFrame width="read">
      <PageHeader title="세계관 만들기" back={{ href: "/my/worlds", label: "내 세계관" }} action={<WorldPrivacyBadge />} />
      <Suspense fallback={<Skeleton className="h-96 w-full rounded-card" />}>
        <NewWorld />
      </Suspense>
    </PageFrame>
  );
}

async function NewWorld() {
  await requireUser("/my/worlds/new");
  return <WorldEditorScreen world={null} />;
}
