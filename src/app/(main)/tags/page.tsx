import { Suspense } from "react";
import type { Metadata } from "next";
import { DiscoverPage } from "@/components/discover/discover-tabs";
import { FilterPanel, TagPicker } from "@/components/discover/filter-chips";
import { LIST_SORT_OPTIONS, listSort } from "@/components/discover/ranking-options";
import { EmptyWorks } from "@/components/discover/section";
import { CoverGrid, CoverGridSkeleton } from "@/components/discover/tab-board";
import { parseSelectedTags, tagKey } from "@/lib/discover";
import { explorerTags, listCharacters } from "@/lib/queries/characters";
import { guestTags, guestTagWorks } from "@/lib/queries/guest-tags";
import { getCurrentUser } from "@/lib/session";

export const metadata: Metadata = { title: "태그" };

/*
 * 태그로 찾기. 태그 칩 한 줄 바로 아래에 작품이 있고, 고르지 않았으면 많이 찾는 작품을 보인다. 여러 개를 고르면 모두 가진 작품만 남는다.
 * 태그 조합 주소(/tags?selected=…)로 가는 링크에는 모두 rel="nofollow"를 단다 (lib/discover.ts tagsHref, app/robots.ts).
 */
export default function TagsPage(props: PageProps<"/tags">) {
  return (
    <DiscoverPage>
      <Suspense fallback={<CoverGridSkeleton row />}>
        <TagExplorer searchParams={props.searchParams} />
      </Suspense>
    </DiscoverPage>
  );
}

const LIMIT = 60;

async function TagExplorer({ searchParams }: { searchParams: PageProps<"/tags">["searchParams"] }) {
  const sp = await searchParams;
  const picked = parseSelectedTags(sp.selected);
  const sort = listSort(sp.sort);
  const viewer = await getCurrentUser();

  // 조합 주소로 몰리는 자동 수집기는 모두 비회원이다. 비회원은 인스턴스가 기억한 값만 써서 DB 연결을 쓰지 않는다 (lib/queries/guest-tags.ts).
  const find = (tagsAll: string[], limit: number) => viewer
    ? listCharacters({ viewer, tagsAll, sort, limit }) : guestTagWorks(tagsAll, sort, limit);
  const [{ primary, popular }, items] = await Promise.all([viewer ? explorerTags(viewer) : guestTags(), find(picked, LIMIT)]);

  const others = popular.filter((t) => !primary.some((p) => tagKey(p.name) === tagKey(t.name)));
  // 주소에 다른 대소문자로 적혀 있어도 화면에 있는 이름으로 보인다.
  const names = new Map([...primary, ...others].map(({ name }) => [tagKey(name), name]));
  const selected = picked.map((name) => names.get(tagKey(name)) ?? name);
  const params = { ...(selected.length && { selected: selected.join(",") }), ...(sort !== "popular" && { sort }) };

  return (
    <FilterPanel basePath="/tags" params={params} className="flex flex-col gap-2">
      <h1 className="sr-only">태그로 찾기</h1>
      <TagPicker sort={LIST_SORT_OPTIONS} groups={[
        { title: "대표 태그", names: primary.map((t) => t.name) },
        { title: "인기 태그", names: others.map((t) => t.name) },
      ]} />
      {items.length ? <CoverGrid items={items} /> : (
        <EmptyWorks title={selected.length ? "고른 태그를 모두 가진 작품이 없어요" : "아직 작품이 없어요"}
          action={selected.length ? { href: "/tags", label: "태그 모두 해제" } : undefined}
          works={{ title: "많이 찾는 작품", items: selected.length ? await find([], 12) : [] }} />
      )}
    </FilterPanel>
  );
}
