import { Suspense } from "react";
import Link from "next/link";
import { Plus } from "lucide-react";
import { DiscoverPage } from "@/components/discover/discover-tabs";
import { publicCollectionMetadata } from "@/components/discover/genre-shelf";
import { FilterPanel, FilterPick } from "@/components/discover/filter-chips";
import { LIST_SORT_OPTIONS, listSort, PAIRING_PICKS } from "@/components/discover/ranking-options";
import { EmptyWorks } from "@/components/discover/section";
import { CoverGrid, CoverGridSkeleton, FilterRow } from "@/components/discover/tab-board";
import { CHIP_BOX, ChipPill } from "@/components/ui/chip";
import { pickParams, tagsHref } from "@/lib/discover";
import { listCharacters } from "@/lib/queries/characters";
import { PUBLIC_ORIGIN } from "@/lib/public-work";
import { getCurrentUser } from "@/lib/session";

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

/** 태그 하나의 작품. 탭에 없는 이름이라 고르기 줄 위에 제목으로 보인다 */
export default function TagPage(props: PageProps<"/tags/[tag]">) {
  return (
    <DiscoverPage>
      <Suspense fallback={<CoverGridSkeleton title row />}>
        <TagList params={props.params} searchParams={props.searchParams} />
      </Suspense>
    </DiscoverPage>
  );
}

async function TagList(props: Pick<PageProps<"/tags/[tag]">, "params" | "searchParams">) {
  // 페이지 본문의 동적 경로는 메타데이터와 달리 인코딩된 채로 올 수 있다.
  const { tag: raw } = await props.params;
  let tag = raw;
  try { tag = decodeURIComponent(raw); } catch { /* % 문자가 포함된 원래 이름을 그대로 사용한다. */ }
  const params = pickParams(await props.searchParams, ["sort", "pairing"]);
  const items = await listCharacters({ viewer: await getCurrentUser(), tag, sort: listSort(params.sort), pairing: params.pairing, limit: 60 });
  return (
    <FilterPanel basePath={`/tags/${encodeURIComponent(tag)}`} params={params} className="flex flex-col gap-2">
      <FilterRow title={items.length ? `#${tag}` : "태그"} showTitle>
        <FilterPick label="정렬" name="sort" options={LIST_SORT_OPTIONS} />
        <FilterPick label="관계" name="pairing" options={PAIRING_PICKS} />
        {/* 태그 조합 주소(/tags?selected=…)라 크롤러가 따라가지 않게 nofollow (lib/discover.ts tagsHref) */}
        <Link href={tagsHref([tag])} rel="nofollow" prefetch={false} className={CHIP_BOX}>
          <ChipPill className="pl-3"><Plus aria-hidden className="size-4" />태그 더하기</ChipPill>
        </Link>
      </FilterRow>
      {items.length ? <CoverGrid items={items} /> : (
        <EmptyWorks title="이 태그의 작품이 아직 없어요" action={{ href: "/tags", label: "다른 태그 보기" }} />
      )}
    </FilterPanel>
  );
}
