import { Suspense } from "react";
import { notFound, redirect } from "next/navigation";
import { DiscoverPage } from "@/components/discover/discover-tabs";
import { publicCollectionMetadata } from "@/components/discover/genre-shelf";
import { pickParams } from "@/lib/discover";
import { FilterPanel, FilterPick } from "@/components/discover/filter-chips";
import { LIST_SORT_OPTIONS, listSort, PAIRING_PICKS } from "@/components/discover/ranking-options";
import { EmptyWorks } from "@/components/discover/section";
import { CoverGrid, CoverGridSkeleton, FilterRow } from "@/components/discover/tab-board";
import { CATEGORY_RENAMES } from "@/lib/category-renames";
import { listCategories, listCharacters } from "@/lib/queries/characters";
import { PUBLIC_ORIGIN } from "@/lib/public-work";
import { getCurrentUser } from "@/lib/session";

export async function generateMetadata(props: PageProps<"/category/[id]">) {
  const { id } = await props.params;
  const category = (await listCategories()).find(c => c.id === id);
  if (!category || !(await listCharacters({ viewer: await getCurrentUser(), categoryId: id, generalOnly: true, limit: 1 })).length) {
    return { title: "카테고리", robots: { index: false } };
  }
  const url = `${PUBLIC_ORIGIN}/category/${encodeURIComponent(category.id)}`;
  const title = `${category.name} AI 캐릭터 채팅`;
  const description = `${category.name} 작품의 첫 장면과 역할을 골라 아른에서 이야기를 이어 보세요.`;
  return publicCollectionMetadata(title, description, url);
}

/** 카테고리 하나의 작품. 탭에 없는 이름이라 고르기 줄 위에 제목으로 보인다 */
export default function CategoryPage(props: PageProps<"/category/[id]">) {
  return (
    <DiscoverPage>
      <Suspense fallback={<CoverGridSkeleton title row />}>
        <CategoryList params={props.params} searchParams={props.searchParams} />
      </Suspense>
    </DiscoverPage>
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
  const items = await listCharacters({ viewer: await getCurrentUser(), categoryId: id, sort: listSort(params.sort), pairing: params.pairing, limit: 60 });
  return (
    <FilterPanel basePath={`/category/${id}`} params={params} className="flex flex-col gap-2">
      <FilterRow title={category.name} showTitle>
        <FilterPick label="정렬" name="sort" options={LIST_SORT_OPTIONS} />
        <FilterPick label="관계" name="pairing" options={PAIRING_PICKS} />
      </FilterRow>
      {items.length ? <CoverGrid items={items} /> : (
        <EmptyWorks title="조건에 맞는 작품이 없어요" action={{ href: "/categories", label: "다른 카테고리 보기" }} />
      )}
    </FilterPanel>
  );
}
