import { Suspense } from "react";
import Link from "next/link";
import type { Metadata } from "next";
import { UserPlus } from "lucide-react";
import { CharacterGrid, EmptyState, GridSkeleton } from "@/components/discover/section";
import { Button } from "@/components/ui/button";
import { followingCount, listFollowingCharacters } from "@/lib/queries/characters";
import { requireUser } from "@/lib/session";

export const metadata: Metadata = { title: "팔로잉 크리에이터" };

export default function FollowingPage() {
  return (
    <div className="mx-auto flex w-full max-w-6xl flex-col gap-5 px-4 py-5 sm:px-6 sm:py-6">
      <div className="flex flex-col gap-1">
        <h1 className="text-xl font-bold">팔로잉 크리에이터의 캐릭터</h1>
        <p className="text-sm text-muted-foreground">내가 팔로우한 크리에이터가 공개한 캐릭터를 최신순으로 보여 드려요.</p>
      </div>
      <Suspense fallback={<GridSkeleton />}>
        <FollowingList />
      </Suspense>
    </div>
  );
}

async function FollowingList() {
  const viewer = await requireUser("/following");
  const [items, count] = await Promise.all([listFollowingCharacters(viewer, { limit: 120 }), followingCount(viewer.id)]);
  return (
    <div className="flex flex-col gap-4 pb-10">
      {count > 0 && <p className="text-xs text-muted-foreground">팔로우 중인 크리에이터 {count}명</p>}
      <CharacterGrid
        items={items}
        empty={
          <EmptyState
            icon={<UserPlus className="size-5" />}
            title={count ? "팔로우한 크리에이터가 아직 공개한 캐릭터가 없어요" : "아직 팔로우한 크리에이터가 없어요"}
            description="좋아하는 캐릭터의 크리에이터를 팔로우하면 새 캐릭터를 여기서 먼저 만날 수 있어요."
            action={
              <Button asChild className="bg-brand mt-1 h-10 rounded-full px-5 text-white">
                <Link href="/ranking">인기 캐릭터 둘러보기</Link>
              </Button>
            }
          />
        }
      />
    </div>
  );
}
