import { Suspense } from "react";
import type { Metadata } from "next";
import { DiscoverTabs } from "@/components/discover/discover-tabs";
import { CharacterGrid, GridSkeleton } from "@/components/discover/section";
import { listCharacters } from "@/lib/queries/characters";
import { getCurrentUser } from "@/lib/session";

export const metadata: Metadata = { title: "신작" };

export default function NewPage() {
  return (
    <div className="mx-auto flex w-full max-w-6xl flex-col gap-5 px-4 py-5 sm:px-6">
      <DiscoverTabs />
      <h1 className="text-xl font-bold">새로 올라온 캐릭터</h1>
      <Suspense fallback={<GridSkeleton />}>
        <NewList />
      </Suspense>
    </div>
  );
}

async function NewList() {
  const items = await listCharacters({ viewer: await getCurrentUser(), sort: "new", limit: 60 });
  return <CharacterGrid items={items} />;
}
