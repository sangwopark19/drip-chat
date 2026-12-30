import { Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { BookOpen, Globe, Link2, Plus } from "lucide-react";
import { EmptyState } from "@/components/discover/section";
import { PageFrame, PageHeader } from "@/components/layout/page-header";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { formatDate } from "@/lib/format";
import { requireUser } from "@/lib/session";
import { WORLD_REVIEW_LABEL, WORLDS_MAX } from "@/lib/worlds/shared";
import { listWorlds } from "@/lib/worlds/store";
import { cn } from "@/lib/utils";

export const metadata: Metadata = { title: "내 세계관" };

const header = { title: "내 세계관", back: { href: "/my/characters", label: "내 작품" }, description: "세계관 설정과 로어북을 한 번 만들어 여러 작품에 연결해요." };
const createButton = (
  <Button asChild size="lg" className="px-4">
    <Link href="/my/worlds/new"><Plus aria-hidden /> 세계관 만들기</Link>
  </Button>
);

/** 내 세계관: 여러 작품이 함께 쓰는 세계관 설정·로어북을 만들고 고친다. 세계관은 만든 제작자에게만 보인다 */
export default function MyWorldsPage() {
  return (
    <PageFrame>
      <Suspense fallback={<MyWorldsSkeleton />}>
        <MyWorlds />
      </Suspense>
    </PageFrame>
  );
}

async function MyWorlds() {
  const me = await requireUser("/my/worlds");
  const worlds = await listWorlds(me.id);
  const full = worlds.length >= WORLDS_MAX;
  // 만들기 버튼은 한 화면에 하나다. 빈 상태에서는 가운데에 둔다.
  if (worlds.length === 0) {
    return (
      <>
        <PageHeader {...header} />
        <EmptyState title="아직 만든 세계관이 없어요" action={createButton} />
      </>
    );
  }

  return (
    <>
      <PageHeader {...header} action={!full && createButton} />
      <p className="text-label tabular-nums text-muted-foreground">
        {full ? `세계관은 ${WORLDS_MAX}개까지 만들 수 있어요` : `${worlds.length}/${WORLDS_MAX}개`}
      </p>
      <ul className="grid gap-3 lg:grid-cols-2">
        {worlds.map((world) => (
          <li key={world.id} className="min-w-0">
            <Link
              href={`/my/worlds/${world.id}`}
              className="flex h-full flex-col gap-2 rounded-card border border-border/70 bg-card p-4 transition-colors hover:border-primary/50"
            >
              <span className="flex items-center justify-between gap-3">
                <span className="flex min-w-0 items-center gap-2 text-body font-bold">
                  <Globe aria-hidden className="size-4 shrink-0 text-muted-foreground" />
                  <span className="truncate">{world.name}</span>
                  {world.reviewStatus !== "approved" && (
                    <span className={cn("shrink-0 text-label font-bold", world.reviewStatus === "rejected" ? "text-destructive" : "text-amber-400")}>
                      {WORLD_REVIEW_LABEL[world.reviewStatus]}
                    </span>
                  )}
                </span>
                <span className="shrink-0 text-label text-muted-foreground">수정 {formatDate(world.updatedAt)}</span>
              </span>
              <span className="flex flex-wrap items-center gap-x-4 gap-y-1 text-label tabular-nums text-muted-foreground">
                <span>세계관 설정 {world.promptLength.toLocaleString()}자</span>
                <span className="flex items-center gap-1">
                  <BookOpen aria-hidden className="size-3.5" /> 로어북 {world.lorebookCount}개
                </span>
                <span className="flex items-center gap-1">
                  <Link2 aria-hidden className="size-3.5" /> 연결한 작품 {world.linkedCount}개
                </span>
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </>
  );
}

function MyWorldsSkeleton() {
  return (
    <>
      <PageHeader {...header} action={createButton} />
      <Skeleton className="h-4 w-12" />
      <div aria-busy className="grid gap-3 lg:grid-cols-2">
        {Array.from({ length: 3 }, (_, i) => (
          <Skeleton key={i} className="h-20 w-full rounded-card" />
        ))}
      </div>
    </>
  );
}
