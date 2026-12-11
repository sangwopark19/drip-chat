import { Suspense } from "react";
import Link from "next/link";
import type { Metadata } from "next";
import { UserPlus } from "lucide-react";
import { EmptyState } from "@/components/discover/section";
import { CoverGrid, CoverGridSkeleton, TabHeader } from "@/components/discover/tab-board";
import { Button } from "@/components/ui/button";
import { homeSerif } from "@/lib/fonts";
import { followingCount, listFollowingCharacters } from "@/lib/queries/characters";
import { requireUser } from "@/lib/session";
import { cn } from "@/lib/utils";

export const metadata: Metadata = { title: "팔로잉 제작자" };

/** 팔로잉 제작자의 캐릭터. 탐색 탭과 같은 표지 격자로 보여 준다 */
export default function FollowingPage() {
  return (
    <div className={cn(homeSerif.variable, "mx-auto flex w-full max-w-6xl flex-col gap-6 px-4 py-6 sm:px-6 lg:gap-8 lg:py-8")}>
      <TabHeader title="팔로잉 제작자의 캐릭터" description="내가 팔로우한 제작자가 공개한 캐릭터를 최신순으로 보여 드려요." />
      <Suspense fallback={<CoverGridSkeleton />}>
        <FollowingList />
      </Suspense>
    </div>
  );
}

async function FollowingList() {
  const viewer = await requireUser("/following");
  const [items, count] = await Promise.all([listFollowingCharacters(viewer, { limit: 120 }), followingCount(viewer.id)]);
  return (
    <div className="flex flex-col gap-4 pb-10 lg:gap-5">
      {count > 0 && <p className="text-xs font-medium text-muted-foreground lg:text-sm">팔로우 중인 제작자 {count}명</p>}
      {items.length ? (
        <CoverGrid items={items} />
      ) : (
        <EmptyState
          icon={<UserPlus className="size-5" />}
          title={count ? "팔로우한 제작자가 아직 공개한 캐릭터가 없어요" : "아직 팔로우한 제작자가 없어요"}
          description="좋아하는 캐릭터의 제작자를 팔로우하면 새 캐릭터를 여기서 먼저 만날 수 있어요."
          action={
            <Button asChild className="bg-brand mt-1 h-10 rounded-full px-5 text-white">
              <Link href="/ranking">인기 캐릭터 둘러보기</Link>
            </Button>
          }
        />
      )}
    </div>
  );
}
