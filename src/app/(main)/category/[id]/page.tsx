import { Suspense } from "react";
import { notFound, redirect } from "next/navigation";
import { DiscoverTabs } from "@/components/discover/discover-tabs";
import { FilterChips, pickParams } from "@/components/discover/filter-chips";
import { EmptyState } from "@/components/discover/section";
import { CoverGrid, CoverGridSkeleton, TabHeader } from "@/components/discover/tab-board";
import { CATEGORY_RENAMES } from "@/lib/category-renames";
import { homeSerif } from "@/lib/fonts";
import { PAIRING_FILTER_OPTIONS } from "@/lib/pairing";
import { listCategories, listCharacters } from "@/lib/queries/characters";
import { getCurrentUser } from "@/lib/session";
import { cn } from "@/lib/utils";

/** 카테고리 하나의 캐릭터. 탐색 탭과 같은 머리·정렬 묶음·표지 격자를 쓴다 */
export default function CategoryPage(props: PageProps<"/category/[id]">) {
  return (
    <div className={cn(homeSerif.variable, "mx-auto flex w-full max-w-6xl flex-col gap-5 px-4 py-5 sm:px-6")}>
      <DiscoverTabs />
      <Suspense fallback={<CoverGridSkeleton header />}>
        <CategoryList params={props.params} searchParams={props.searchParams} />
      </Suspense>
    </div>
  );
}

async function CategoryList(props: Pick<PageProps<"/category/[id]">, "params" | "searchParams">) {
  const { id } = await props.params;
  const params = pickParams(await props.searchParams, ["sort", "pairing"]);
  const category = (await listCategories()).find((c) => c.id === id);
  if (!category) {
    // 2026-10-30 전 카테고리 주소(/category/office 등)는 옮겨 간 카테고리로 보낸다.
    const renamed = CATEGORY_RENAMES[id];
    if (renamed && renamed !== id) redirect(`/category/${renamed}`);
    notFound();
  }
  const sort = params.sort === "new" ? "new" : params.sort === "likes" ? "likes" : "popular";
  const items = await listCharacters({ viewer: await getCurrentUser(), categoryId: id, sort, pairing: params.pairing, limit: 60 });
  return (
    <div className="flex flex-col gap-6 pb-10 lg:gap-8">
      <TabHeader title={category.name}>
        <FilterChips
          variant="segmented"
          label="정렬"
          basePath={`/category/${id}`}
          params={params}
          name="sort"
          options={[
            { value: "popular", label: "대화순" },
            { value: "likes", label: "좋아요순" },
            { value: "new", label: "최신순" },
          ]}
        />
        <FilterChips variant="segmented" label="관계 장르" basePath={`/category/${id}`} params={params} name="pairing" options={PAIRING_FILTER_OPTIONS} />
      </TabHeader>
      {items.length ? <CoverGrid items={items} /> : <EmptyState title="조건에 맞는 캐릭터가 없어요" />}
    </div>
  );
}
