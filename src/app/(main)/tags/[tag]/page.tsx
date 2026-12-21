import { Suspense } from "react";
import Link from "next/link";
import { Layers } from "lucide-react";
import { DiscoverTabs } from "@/components/discover/discover-tabs";
import { publicCollectionMetadata } from "@/components/discover/genre-shelf";
import { FilterChips, pickParams } from "@/components/discover/filter-chips";
import { EmptyState } from "@/components/discover/section";
import { CoverGrid, CoverGridSkeleton, TabHeader } from "@/components/discover/tab-board";
import { tagsHref } from "@/lib/discover";
import { homeSerif } from "@/lib/fonts";
import { PAIRING_FILTER_OPTIONS } from "@/lib/pairing";
import { listCharacters, type CharacterSort } from "@/lib/queries/characters";
import { PUBLIC_ORIGIN } from "@/lib/public-work";
import { getCurrentUser } from "@/lib/session";
import { cn } from "@/lib/utils";

const SORTS: Record<string, CharacterSort> = { popular: "popular", likes: "likes", new: "new" };

export async function generateMetadata(props: PageProps<"/tags/[tag]">) {
  // 메타데이터의 tag는 이미 디코딩되어 있으므로 %를 다시 해석하지 않는다.
  const { tag } = await props.params;
  const [publicWork] = tag.length <= 30 && tag !== "." && tag !== ".."
    ? await listCharacters({ viewer: await getCurrentUser(), tag, generalOnly: true, limit: 1 })
    : [];
  if (!publicWork) return { title: "태그", robots: { index: false } };
  const url = `${PUBLIC_ORIGIN}/tags/${encodeURIComponent(tag)}`;
  const title = `#${tag} AI 캐릭터 채팅`;
  const description = `#${tag} 소재에 어울리는 이야기를 골라 아른에서 대화해 보세요.`;
  return publicCollectionMetadata(title, description, url);
}

/** 태그 하나의 캐릭터. 탐색 탭과 같은 머리·정렬 묶음·표지 격자를 쓴다 */
export default function TagPage(props: PageProps<"/tags/[tag]">) {
  return (
    <div className={cn(homeSerif.variable, "catalog-width flex flex-col gap-6 pb-6")}>
      <DiscoverTabs />
      <Suspense fallback={<CoverGridSkeleton header />}>
        <TagList params={props.params} searchParams={props.searchParams} />
      </Suspense>
    </div>
  );
}

async function TagList(props: Pick<PageProps<"/tags/[tag]">, "params" | "searchParams">) {
  // 페이지 본문의 동적 경로는 메타데이터와 달리 인코딩된 채로 올 수 있다.
  const { tag: raw } = await props.params;
  let tag = raw;
  try { tag = decodeURIComponent(raw); } catch { /* % 문자가 포함된 원래 이름을 그대로 사용한다. */ }
  const params = pickParams(await props.searchParams, ["sort", "pairing"]);
  const sort = SORTS[params.sort ?? ""] ?? "popular";
  const items = await listCharacters({ viewer: await getCurrentUser(), tag, sort, pairing: params.pairing, limit: 60 });
  const basePath = `/tags/${encodeURIComponent(tag)}`;
  return (
    <div className="flex flex-col gap-6 pb-10 lg:gap-8">
      <TabHeader
        title={items.length ? `#${tag}` : "태그 탐색"}
        aside={
          // 태그 조합 주소(/tags?selected=…)라 크롤러가 따라가지 않게 nofollow (lib/discover.ts tagsHref)
          <Link
            href={tagsHref([tag])}
            rel="nofollow"
            className="flex items-center gap-1 rounded-full border border-border/70 bg-card px-3 py-1.5 text-xs font-medium text-muted-foreground shadow-[0_1px_2px_rgb(0_0_0/0.03)] transition hover:text-foreground lg:text-[13px]"
          >
            <Layers className="size-3.5" />
            다른 태그와 함께 보기
          </Link>
        }
      >
        <FilterChips
          variant="segmented"
          label="정렬"
          basePath={basePath}
          params={params}
          name="sort"
          options={[
            { value: "popular", label: "대화순" },
            { value: "likes", label: "좋아요순" },
            { value: "new", label: "최신순" },
          ]}
        />
        <FilterChips variant="segmented" label="관계 장르" basePath={basePath} params={params} name="pairing" options={PAIRING_FILTER_OPTIONS} />
      </TabHeader>
      {items.length ? <CoverGrid items={items} /> : <EmptyState title="조건에 맞는 캐릭터가 없어요" />}
    </div>
  );
}
