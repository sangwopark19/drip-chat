import { Suspense } from "react";
import type { Metadata } from "next";
import { DiscoverTabs } from "@/components/discover/discover-tabs";
import { CharacterGrid, GridSkeleton } from "@/components/discover/section";
import { listCharacters } from "@/lib/queries/characters";
import { getCurrentUser } from "@/lib/session";

export const metadata: Metadata = { title: "공식 캐릭터" };

export default function OfficialPage() {
  return (
    <div className="mx-auto flex w-full max-w-6xl flex-col gap-5 px-4 py-5 sm:px-6">
      <DiscoverTabs />
      <div>
        <h1 className="text-xl font-bold">드립 공식 캐릭터</h1>
        <p className="mt-1 text-sm text-muted-foreground">운영팀이 직접 만들고 다듬은 캐릭터예요.</p>
      </div>
      <Suspense fallback={<GridSkeleton />}>
        <OfficialList />
      </Suspense>
    </div>
  );
}

async function OfficialList() {
  const items = await listCharacters({ viewer: await getCurrentUser(), officialOnly: true, sort: "popular", limit: 60 });
  return <CharacterGrid items={items} />;
}
