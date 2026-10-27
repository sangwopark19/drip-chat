import { Suspense } from "react";
import { notFound } from "next/navigation";
import { DiscoverTabs } from "@/components/discover/discover-tabs";
import { FilterChips, pickParams } from "@/components/discover/filter-chips";
import { CharacterGrid, GridSkeleton } from "@/components/discover/section";
import { PAIRING_FILTER_OPTIONS } from "@/lib/pairing";
import { listCategories, listCharacters } from "@/lib/queries/characters";
import { getCurrentUser } from "@/lib/session";

export default function CategoryPage(props: PageProps<"/category/[id]">) {
  return (
    <div className="mx-auto flex w-full max-w-6xl flex-col gap-5 px-4 py-5 sm:px-6">
      <DiscoverTabs />
      <Suspense fallback={<GridSkeleton />}>
        <CategoryList params={props.params} searchParams={props.searchParams} />
      </Suspense>
    </div>
  );
}

async function CategoryList(props: Pick<PageProps<"/category/[id]">, "params" | "searchParams">) {
  const { id } = await props.params;
  const params = pickParams(await props.searchParams, ["sort", "pairing"]);
  const category = (await listCategories()).find((c) => c.id === id);
  if (!category) notFound();
  const sort = params.sort === "new" ? "new" : params.sort === "likes" ? "likes" : "popular";
  const items = await listCharacters({ viewer: await getCurrentUser(), categoryId: id, sort, pairing: params.pairing, limit: 60 });
  return (
    <div className="flex flex-col gap-4 pb-10">
      <h1 className="text-xl font-bold">{category.name}</h1>
      <FilterChips
        basePath={`/category/${id}`}
        params={params}
        name="sort"
        options={[
          { value: "popular", label: "대화순" },
          { value: "likes", label: "좋아요순" },
          { value: "new", label: "최신순" },
        ]}
      />
      <FilterChips basePath={`/category/${id}`} params={params} name="pairing" options={PAIRING_FILTER_OPTIONS} />
      <CharacterGrid items={items} />
    </div>
  );
}
