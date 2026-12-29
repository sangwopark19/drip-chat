import { cache } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { pickParams } from "@/lib/discover";
import { FilterChips, FilterPanel, TopicLinks } from "@/components/discover/filter-chips";
import { EmptyState } from "@/components/discover/section";
import { CoverGrid } from "@/components/discover/tab-board";
import { GENRE_LABELS, genreFilter, visibleTopic, type Genre } from "@/lib/genre";
import { PAIRING_FILTER_OPTIONS, pairingFilterOf } from "@/lib/pairing";
import { PUBLIC_ORIGIN } from "@/lib/public-work";
import { collectionTopics, listCharacters } from "@/lib/queries/characters";
import { canSeeAdult, getCurrentUser } from "@/lib/session";

const descriptions: Record<Genre, string> = {
  bl: "남자와 남자의 로맨스",
  hl: "남자와 여자의 로맨스",
  gl: "여자와 여자의 로맨스",
  romance: "로맨스부터 로맨스판타지까지",
  "drip-only": "아른에서만 만나는 이야기",
};

export const genreTopics = cache(async (genre: Genre, pairing = "all", generalOnly = false) => {
  const viewer = await getCurrentUser();
  return collectionTopics(viewer, { ...genreFilter(genre, pairing), generalOnly });
});

/** 공유할 때 정렬·필터·추적 쿼리는 제외하고 일반 공개작에 달린 태그만 쓴다. */
export async function genreMetadata(genre: Genre): Promise<Metadata> {
  const viewer = await getCurrentUser();
  const topics = await genreTopics(genre, "all", canSeeAdult(viewer));
  const title = `${GENRE_LABELS[genre]} AI 캐릭터 채팅`;
  const examples = topics.slice(0, 3).map((t) => `#${t}`).join(" ");
  const description = `${descriptions[genre]}. ${examples ? examples + " 등 " : ""}마음에 드는 소재와 첫 장면을 골라 직접 대화를 시작해 보세요.`;
  const url = `${PUBLIC_ORIGIN}/${genre}`;
  // 해시태그가 없던 이전 작품도 목록에는 올라온다.
  const hasWork = topics.length || (await listCharacters({ viewer, ...genreFilter(genre), generalOnly: true, limit: 1 })).length;
  if (!hasWork) return { title, robots: { index: false } };
  return publicCollectionMetadata(title, description, url);
}

/** 하위 openGraph 객체는 상위 설정을 통째로 덮어쓰므로 기본 공유 그림도 명시한다. */
export function publicCollectionMetadata(title: string, description: string, url: string): Metadata {
  const images = [`${PUBLIC_ORIGIN}/opengraph-image`];
  return {
    title, description, alternates: { canonical: url },
    openGraph: { type: "website", siteName: "아른", locale: "ko_KR", title, description, url, images },
    twitter: { card: "summary_large_image", title, description, images },
  };
}

/** 관계 장르와 무관하게 로맨스·단독작을 발견한다. 분류를 바꾸면 기존 소재 필터를 푼다. */
export async function CollectionList({ genre, searchParams }: {
  genre: "romance" | "drip-only";
  searchParams: PageProps<"/drip-only">["searchParams"];
}) {
  const basePath = `/${genre}`;
  const params = pickParams(await searchParams, ["sort", "pairing", "tag"]);
  const pairing = params.pairing === "none" ? "none" : pairingFilterOf(params.pairing);
  const sort = params.sort === "likes" || params.sort === "new" ? params.sort : "popular";
  const [viewer, topics] = await Promise.all([getCurrentUser(), genreTopics(genre, pairing, false)]);
  const tag = visibleTopic(params.tag, topics);
  const items = await listCharacters({ viewer, ...genreFilter(genre, pairing), tag, sort, limit: 60 });
  const filters = { sort, pairing, ...(tag && { tag }) };
  return (
    <FilterPanel basePath={basePath} params={filters} className="flex min-w-0 flex-col gap-5 pb-10 lg:gap-6">
      <div className="flex flex-wrap items-center gap-2">
        <FilterChips label="관계 장르" name="pairing" rel="nofollow"
          options={[...PAIRING_FILTER_OPTIONS, { value: "none", label: "관계 미지정" }]} />
        <FilterChips label="정렬" name="sort" rel="nofollow"
          options={[{ value: "popular", label: "대화순" }, { value: "likes", label: "좋아요순" }, { value: "new", label: "최신순" }]} />
      </div>
      <TopicLinks topics={topics} />
      {items.length ? <CoverGrid items={items} /> : (
        <EmptyState title="이 조건으로 볼 수 있는 작품이 없어요"
          action={<Link className="text-sm font-semibold text-primary" href={pairing !== "all" ? basePath : "/tags"}>
            {pairing !== "all" ? "관계 장르 전체 보기" : "다른 소재 찾기"}
          </Link>} />
      )}
    </FilterPanel>
  );
}
