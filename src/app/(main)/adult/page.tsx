import { Suspense } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import type { Metadata } from "next";
import { AdultGate } from "@/components/character/adult-gate";
import { DiscoverTabs } from "@/components/discover/discover-tabs";
import { pickParams } from "@/lib/discover";
import { CharacterGrid, GridSkeleton } from "@/components/discover/section";
import { HIDDEN_ADULT_PAGE_TITLE } from "@/lib/adult-content";
import { listCharacters, popularTags, type CharacterSort } from "@/lib/queries/characters";
import { canSeeAdult, getCurrentUser } from "@/lib/session";
import { discoverSettings, isAdultContentVisible } from "@/lib/settings";
import { FilterChips, FilterPanel } from "@/components/discover/filter-chips";

export async function generateMetadata(): Promise<Metadata> {
  await connection();
  // 성인 콘텐츠를 숨기는 중에는 브라우저 제목에도 성인 탭 이름을 남기지 않는다.
  return { title: (await isAdultContentVisible()) ? "짜릿한" : HIDDEN_ADULT_PAGE_TITLE };
}

const SORTS: Record<string, CharacterSort> = { popular: "popular", likes: "likes", new: "new" };
const SORT_OPTIONS = [
  { value: "popular", label: "대화순" },
  { value: "likes", label: "좋아요순" },
  { value: "new", label: "최신순" },
];

export default function AdultPage(props: PageProps<"/adult">) {
  return (
    <div className="catalog-width flex flex-col gap-6 pb-6">
      <DiscoverTabs />
      <Suspense fallback={<GridSkeleton />}>
        <AdultContent searchParams={props.searchParams} />
      </Suspense>
    </div>
  );
}

async function AdultContent({ searchParams }: { searchParams: PageProps<"/adult">["searchParams"] }) {
  const [viewer, settings] = await Promise.all([getCurrentUser(), discoverSettings()]);
  if (!settings.adultContentVisible) notFound();
  if (!canSeeAdult(viewer)) {
    return (
      <AdultGate destination="/adult" guest={!viewer} verified={!!viewer?.adultVerified}
        expired={!!viewer?.adultVerifiedAt} bonus={settings.signupBonusEnabled} />
    );
  }

  const params = pickParams(await searchParams, ["sort", "tag"]);
  const sort = SORTS[params.sort ?? ""] ?? "popular";
  const [items, tags] = await Promise.all([
    listCharacters({ viewer, adultOnly: true, tag: params.tag, sort, limit: 60 }),
    popularTags(16, viewer, { adultOnly: true }),
  ]);
  return (
    <FilterPanel basePath="/adult" params={params} className="flex flex-col gap-4 pb-10">
      <div className="flex flex-col gap-1">
        <h1 className="flex items-center gap-2 text-xl font-bold">
          짜릿한
          <span className="rounded bg-red-600 px-1.5 text-xs font-bold leading-5 text-white">19</span>
        </h1>
        <div className="flex flex-wrap items-center justify-between gap-x-2 text-sm text-muted-foreground">
          <p>성인 인증을 마친 분께만 보이는 캐릭터예요.</p>
          <Link href="/settings/safety" className="inline-flex min-h-11 items-center font-semibold underline underline-offset-4">세이프티 설정</Link>
        </div>
      </div>
      {tags.length > 0 && (
        <FilterChips label="태그" variant="chips" name="tag"
          options={[{ value: "", label: "전체" }, ...tags.map(t => ({ value: t.name, label: "#" + t.name }))]} />
      )}
      <FilterChips variant="small" label="정렬" name="sort" options={SORT_OPTIONS} />
      <CharacterGrid items={items} />
    </FilterPanel>
  );
}
