import { Suspense } from "react";
import { DiscoverTabs } from "@/components/discover/discover-tabs";
import { CharacterGrid, GridSkeleton } from "@/components/discover/section";
import { listCharacters } from "@/lib/queries/characters";
import { getCurrentUser } from "@/lib/session";

export async function generateMetadata(props: PageProps<"/tags/[tag]">) {
  const { tag } = await props.params;
  return { title: `#${decodeURIComponent(tag)}` };
}

export default function TagPage(props: PageProps<"/tags/[tag]">) {
  return (
    <div className="mx-auto flex w-full max-w-6xl flex-col gap-5 px-4 py-5 sm:px-6">
      <DiscoverTabs />
      <Suspense fallback={<GridSkeleton />}>
        <TagList params={props.params} />
      </Suspense>
    </div>
  );
}

async function TagList({ params }: { params: PageProps<"/tags/[tag]">["params"] }) {
  const tag = decodeURIComponent((await params).tag);
  const items = await listCharacters({ viewer: await getCurrentUser(), tag, sort: "popular", limit: 60 });
  return (
    <div className="flex flex-col gap-4 pb-10">
      <h1 className="text-xl font-bold">#{tag}</h1>
      <CharacterGrid items={items} />
    </div>
  );
}
