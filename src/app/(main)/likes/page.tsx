import { Suspense } from "react";
import Link from "next/link";
import type { Metadata } from "next";
import { Heart } from "lucide-react";
import { CharacterGrid, EmptyState, GridSkeleton } from "@/components/discover/section";
import { Button } from "@/components/ui/button";
import { listLikedCharacters } from "@/lib/queries/characters";
import { requireUser } from "@/lib/session";

export const metadata: Metadata = { title: "관심 캐릭터" };

export default function LikesPage() {
  return (
    <div className="mx-auto flex w-full max-w-6xl flex-col gap-5 px-4 py-5 sm:px-6 sm:py-6">
      <div className="flex flex-col gap-1">
        <h1 className="text-xl font-bold">관심 캐릭터</h1>
        <p className="text-sm text-muted-foreground">좋아요를 누른 캐릭터를 모아 봤어요. 하트를 누르면 바로 빼거나 다시 담을 수 있어요.</p>
      </div>
      <Suspense fallback={<GridSkeleton />}>
        <LikedList />
      </Suspense>
    </div>
  );
}

async function LikedList() {
  const viewer = await requireUser("/likes");
  const items = await listLikedCharacters(viewer, 120);
  return (
    <div className="pb-10">
      <CharacterGrid
        items={items}
        liked
        empty={
          <EmptyState
            icon={<Heart className="size-5" />}
            title="아직 관심 캐릭터가 없어요"
            description="마음에 드는 캐릭터의 하트를 눌러 담아 두면 여기서 다시 볼 수 있어요."
            action={
              <Button asChild className="bg-brand mt-1 h-10 rounded-full px-5 text-white">
                <Link href="/">캐릭터 보러 가기</Link>
              </Button>
            }
          />
        }
      />
    </div>
  );
}
