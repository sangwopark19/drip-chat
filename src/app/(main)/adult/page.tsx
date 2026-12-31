import { Suspense } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import type { Metadata } from "next";
import { AdultGate } from "@/components/character/adult-gate";
import { DiscoverPage } from "@/components/discover/discover-tabs";
import { FilterChips, FilterPanel } from "@/components/discover/filter-chips";
import { LIST_SORT_OPTIONS, listSort } from "@/components/discover/ranking-options";
import { EmptyWorks } from "@/components/discover/section";
import { CoverGrid, CoverGridSkeleton } from "@/components/discover/tab-board";
import { pickParams } from "@/lib/discover";
import { HIDDEN_ADULT_PAGE_TITLE } from "@/lib/adult-content";
import { listCharacters, popularTags } from "@/lib/queries/characters";
import { canSeeAdult, getCurrentUser } from "@/lib/session";
import { discoverSettings, isAdultContentVisible } from "@/lib/settings";

export async function generateMetadata(): Promise<Metadata> {
  await connection();
  // 성인 콘텐츠를 숨기는 중에는 브라우저 제목에도 성인 탭 이름을 남기지 않는다.
  return { title: (await isAdultContentVisible()) ? "짜릿한" : HIDDEN_ADULT_PAGE_TITLE };
}

export default function AdultPage(props: PageProps<"/adult">) {
  return (
    <DiscoverPage>
      <Suspense fallback={<CoverGridSkeleton row />}>
        <AdultContent searchParams={props.searchParams} />
      </Suspense>
    </DiscoverPage>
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
  const [items, tags] = await Promise.all([
    listCharacters({ viewer, adultOnly: true, tag: params.tag, sort: listSort(params.sort), limit: 60 }),
    popularTags(16, viewer, { adultOnly: true }),
  ]);
  return (
    <FilterPanel basePath="/adult" params={params} className="flex flex-col gap-1 pt-3">
      <h1 className="flex items-center gap-2 text-title font-bold">
        짜릿한
        <span className="rounded bg-red-600 px-1.5 text-xs font-bold leading-5 text-white">19</span>
      </h1>
      <div className="flex flex-wrap items-center justify-between gap-x-2 text-sub text-muted-foreground">
        <p>성인 인증을 마친 분께만 보이는 캐릭터예요.</p>
        <Link href="/settings/safety" className="inline-flex min-h-11 items-center font-semibold underline underline-offset-4">세이프티 설정</Link>
      </div>
      {tags.length > 0 && (
        <FilterChips label="태그" name="tag"
          options={[{ value: "", label: "전체" }, ...tags.map(t => ({ value: t.name, label: "#" + t.name }))]} />
      )}
      <FilterChips label="정렬" name="sort" options={LIST_SORT_OPTIONS} />
      <div className="pt-1">
        {items.length ? <CoverGrid items={items} /> : <EmptyWorks title="조건에 맞는 작품이 없어요" action={{ href: "/adult", label: "조건 모두 지우기" }} />}
      </div>
    </FilterPanel>
  );
}
