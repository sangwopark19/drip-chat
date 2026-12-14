import { Suspense } from "react";
import Link from "next/link";
import type { Metadata } from "next";
import { Heart } from "lucide-react";
import { EmptyState } from "@/components/discover/section";
import { CoverGrid, CoverGridSkeleton, TabHeader } from "@/components/discover/tab-board";
import { Button } from "@/components/ui/button";
import { homeSerif } from "@/lib/fonts";
import { listLikedCharacters } from "@/lib/queries/characters";
import { requireUser } from "@/lib/session";
import { cn } from "@/lib/utils";

export const metadata: Metadata = { title: "관심 캐릭터" };

/** 관심 캐릭터. 탐색 탭과 같은 표지 격자에, 표지마다 좋아요 토글을 띄워 바로 빼거나 다시 담는다 */
export default function LikesPage() {
  return (
    <div className={cn(homeSerif.variable, "mx-auto flex w-full max-w-6xl flex-col gap-6 px-4 py-6 sm:px-6 lg:gap-8 lg:py-8")}>
      <TabHeader title="관심 캐릭터" description="좋아요를 누른 캐릭터를 모아 봤어요. 하트를 누르면 바로 빼거나 다시 담을 수 있어요." />
      <Suspense fallback={<CoverGridSkeleton />}>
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
      {items.length ? (
        <CoverGrid items={items} liked />
      ) : (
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
      )}
    </div>
  );
}
