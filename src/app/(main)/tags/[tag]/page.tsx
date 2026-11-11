import { Suspense } from "react";
import Link from "next/link";
import { Layers } from "lucide-react";
import { DiscoverTabs } from "@/components/discover/discover-tabs";
import { FilterChips, pickParams } from "@/components/discover/filter-chips";
import { CharacterGrid, GridSkeleton } from "@/components/discover/section";
import { tagsHref } from "@/lib/discover";
import { PAIRING_FILTER_OPTIONS } from "@/lib/pairing";
import { listCharacters, type CharacterSort } from "@/lib/queries/characters";
import { getCurrentUser } from "@/lib/session";

const SORTS: Record<string, CharacterSort> = { popular: "popular", likes: "likes", new: "new" };

export async function generateMetadata(props: PageProps<"/tags/[tag]">) {
  const { tag } = await props.params;
  return { title: `#${decodeURIComponent(tag)}` };
}

export default function TagPage(props: PageProps<"/tags/[tag]">) {
  return (
    <div className="mx-auto flex w-full max-w-6xl flex-col gap-5 px-4 py-5 sm:px-6">
      <DiscoverTabs />
      <Suspense fallback={<GridSkeleton />}>
        <TagList params={props.params} searchParams={props.searchParams} />
      </Suspense>
    </div>
  );
}

async function TagList(props: Pick<PageProps<"/tags/[tag]">, "params" | "searchParams">) {
  const tag = decodeURIComponent((await props.params).tag);
  const params = pickParams(await props.searchParams, ["sort", "pairing"]);
  const sort = SORTS[params.sort ?? ""] ?? "popular";
  const items = await listCharacters({ viewer: await getCurrentUser(), tag, sort, pairing: params.pairing, limit: 60 });
  return (
    <div className="flex flex-col gap-4 pb-10">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-xl font-bold">#{tag}</h1>
        <Link
          href={tagsHref([tag])}
          rel="nofollow"
          className="flex items-center gap-1 rounded-full border border-border/70 px-3 py-1 text-xs text-muted-foreground hover:text-foreground"
        >
          <Layers className="size-3.5" />
          다른 태그와 함께 보기
        </Link>
      </div>
      <FilterChips
        basePath={`/tags/${encodeURIComponent(tag)}`}
        params={params}
        name="sort"
        options={[
          { value: "popular", label: "대화순" },
          { value: "likes", label: "좋아요순" },
          { value: "new", label: "최신순" },
        ]}
      />
      <FilterChips basePath={`/tags/${encodeURIComponent(tag)}`} params={params} name="pairing" options={PAIRING_FILTER_OPTIONS} />
      <CharacterGrid items={items} />
    </div>
  );
}
