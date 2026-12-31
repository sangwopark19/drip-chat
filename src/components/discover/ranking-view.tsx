import { Suspense } from "react";
import { CoverRow } from "@/components/home/home-sections";
import { DiscoverPage } from "@/components/discover/discover-tabs";
import { FilterPanel, FilterPick, TopicLinks } from "@/components/discover/filter-chips";
import { genreTopics } from "@/components/discover/genre-shelf";
import { EmptyWorks } from "@/components/discover/section";
import { CoverGrid, CoverGridSkeleton, FilterRow } from "@/components/discover/tab-board";
import { pickParams } from "@/lib/discover";
import { visibleTopic } from "@/lib/genre";
import type { PairingFilter } from "@/lib/pairing";
import { listCharacters, NEW_CHARACTER_DAYS, rankCharacters } from "@/lib/queries/characters";
import { getCurrentUser } from "@/lib/session";
import { PAIRING_PICKS, PERIOD_OPTIONS, rankingSelection, SORT_OPTIONS } from "./ranking-options";

type RankingProps = {
  basePath: "/ranking" | "/new" | "/bl" | "/hl" | "/gl";
  /** 화면 읽기용 제목. 눈으로는 고른 탭이 제목이다 */
  title: string;
  /** 관계 장르로 고정한다(BL·HL·GL 탭) */
  pairing?: Exclude<PairingFilter, "all">;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

/**
 * 순위 화면 (랭킹·신작·BL·HL·GL 탭 공용). 고르기 한 줄과 기준 한 줄 아래에서 바로 표지가 시작한다.
 * 대화순·좋아요순은 표지에 순위를 붙이고 최신순은 붙이지 않는다.
 */
export function RankingPage(props: RankingProps) {
  return (
    <DiscoverPage>
      <Suspense fallback={<CoverGridSkeleton row />}>
        <RankingList {...props} />
      </Suspense>
    </DiscoverPage>
  );
}

async function RankingList({ basePath, title, pairing, searchParams }: RankingProps) {
  const params = pickParams(await searchParams, ["period", "sort", pairing ? "tag" : "pairing", ...(basePath === "/ranking" ? ["type"] : [])]);
  // 예전 링크(/ranking?type=new)는 신작 순위로 보여 준다.
  const newOnly = basePath === "/new" || params.type === "new";
  const { sort, ranked, hours, basis } = rankingSelection(params);
  const [viewer, topics] = await Promise.all([getCurrentUser(), pairing ? genreTopics(pairing, "all", false) : []]);
  const tag = visibleTopic(params.tag, topics);
  const filters = { ...params };
  if (tag) filters.tag = tag;
  else delete filters.tag;
  const [items, more] = await Promise.all([
    rankCharacters({ viewer, hours, sort, newOnly, pairing: pairing ?? params.pairing, tag, limit: 60 }),
    pairing ? listCharacters({ viewer, romanceOnly: true, unpairedOnly: true, tag, sort: "new", limit: 6 }) : [],
  ]);
  const rel = tag ? "nofollow" : undefined;

  return (
    <FilterPanel basePath={basePath} params={filters} className="flex flex-col gap-2">
      <FilterRow title={title} note={newOnly ? `공개 ${NEW_CHARACTER_DAYS}일 안 · ${basis}` : basis}>
        {ranked && <FilterPick label="기간" name="period" options={PERIOD_OPTIONS} rel={rel} />}
        <FilterPick label="정렬" name="sort" options={SORT_OPTIONS} rel={rel} />
        {pairing ? <TopicLinks topics={topics} /> : <FilterPick label="관계" name="pairing" options={PAIRING_PICKS} />}
      </FilterRow>
      {items.length ? <CoverGrid items={items} ranked={ranked} /> : (
        <EmptyWorks title="조건에 맞는 작품이 없어요" action={{ href: basePath, label: "조건 모두 지우기" }} />
      )}
      {more.length > 0 && <div className="pt-6"><CoverRow title="관계를 정하지 않은 로맨스" href="/romance?pairing=none" items={more} /></div>}
      <RankingCriteria newOnly={newOnly} />
    </FilterPanel>
  );
}

/** 순위 집계 기준 (JS 없이 열고 닫는 details) */
function RankingCriteria({ newOnly }: { newOnly: boolean }) {
  return (
    <details className="mt-6 max-w-read text-sub text-muted-foreground">
      <summary className="inline-flex min-h-11 cursor-pointer items-center hover:text-foreground">순위 기준</summary>
      <ul className="flex list-disc flex-col gap-1.5 pb-2 pl-4 leading-relaxed">
        <li>
          <b className="text-foreground">대화순</b>은 기간 동안 사용자들이 보낸 메시지 수로 정해요. 실시간은 최근 3시간, 오늘은
          24시간, 이번 주는 7일, 이번 달은 30일이에요.
        </li>
        <li>
          <b className="text-foreground">좋아요순</b>은 같은 기간에 새로 받은 좋아요 수로 정해요.
        </li>
        <li>기간 안의 기록이 같으면 누적 대화·좋아요가 많은 캐릭터가 앞에 와요.</li>
        <li>좋아요순에는 제작자 본인의 좋아요도 들어가요. 대화순에서는 제작자 본인의 대화를 빼요.</li>
        <li>운영팀 계정의 대화와 좋아요는 집계에서 제외해요.</li>
        {newOnly && <li>신작은 처음 공개한 날로부터 {NEW_CHARACTER_DAYS}일 동안 올라요.</li>}
        <li>순위는 접속할 때마다 새로 계산돼요. 비공개·심사 중·운영 조치된 캐릭터는 빠져요.</li>
      </ul>
    </details>
  );
}
