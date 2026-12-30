import { Suspense } from "react";
import type { Metadata } from "next";
import { EmptyWorks } from "@/components/discover/section";
import { CoverGrid, CoverGridSkeleton } from "@/components/discover/tab-board";
import { listLikedCharacters } from "@/lib/queries/characters";
import { requireUser } from "@/lib/session";

export const metadata: Metadata = { title: "관심 캐릭터" };

/** 관심 캐릭터. 표지마다 하트를 띄워 바로 빼거나 다시 담는다 */
export default function LikesPage() {
  return (
    <div className="catalog-width flex flex-col gap-3 pt-4 pb-16 lg:pt-6">
      <h1 className="flex min-h-11 items-center text-page font-bold">관심 캐릭터</h1>
      <Suspense fallback={<CoverGridSkeleton />}>
        <LikedList />
      </Suspense>
    </div>
  );
}

async function LikedList() {
  const viewer = await requireUser("/likes");
  const items = await listLikedCharacters(viewer, 120);
  return items.length ? <CoverGrid items={items} liked />
    : <EmptyWorks title="하트를 누른 작품이 여기 모여요" action={{ href: "/", label: "작품 보러 가기" }} />;
}
