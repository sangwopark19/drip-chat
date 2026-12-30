import { Suspense } from "react";
import type { Metadata } from "next";
import { EmptyWorks } from "@/components/discover/section";
import { CoverGrid, CoverGridSkeleton } from "@/components/discover/tab-board";
import { followingCount, listFollowingCharacters } from "@/lib/queries/characters";
import { requireUser } from "@/lib/session";

export const metadata: Metadata = { title: "팔로잉" };

/** 팔로우한 제작자의 작품. 최근에 공개한 순서다 */
export default function FollowingPage() {
  return (
    <div className="catalog-width flex flex-col gap-3 pt-4 pb-16 lg:pt-6">
      <h1 className="flex min-h-11 items-center text-page font-bold">팔로잉</h1>
      <Suspense fallback={<CoverGridSkeleton />}>
        <FollowingList />
      </Suspense>
    </div>
  );
}

async function FollowingList() {
  const viewer = await requireUser("/following");
  const [items, count] = await Promise.all([listFollowingCharacters(viewer, { limit: 120 }), followingCount(viewer.id)]);
  return items.length ? <CoverGrid items={items} />
    : <EmptyWorks title={count ? "팔로우한 제작자가 아직 공개한 작품이 없어요" : "팔로우한 제작자의 새 작품이 여기 모여요"}
        action={{ href: "/ranking", label: "인기 작품 보기" }} />;
}
