import { Suspense } from "react";
import type { Metadata } from "next";
import { DiscoverPage } from "@/components/discover/discover-tabs";
import { EmptyWorks } from "@/components/discover/section";
import { CoverGrid, CoverGridSkeleton } from "@/components/discover/tab-board";
import { listCharacters } from "@/lib/queries/characters";
import { getCurrentUser } from "@/lib/session";

export const metadata: Metadata = { title: "공식 캐릭터" };

export default function OfficialPage() {
  return (
    <DiscoverPage>
      <div className="flex flex-col pt-3">
        <h1 className="sr-only">아른 공식 캐릭터</h1>
        <Suspense fallback={<CoverGridSkeleton />}>
          <OfficialList />
        </Suspense>
      </div>
    </DiscoverPage>
  );
}

async function OfficialList() {
  const items = await listCharacters({ viewer: await getCurrentUser(), officialOnly: true, sort: "popular", limit: 60 });
  return items.length ? <CoverGrid items={items} />
    : <EmptyWorks title="지금 볼 수 있는 공식 캐릭터가 없어요" action={{ href: "/drip-only", label: "아른 온리 보기" }} />;
}
