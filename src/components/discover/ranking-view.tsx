import { Info } from "lucide-react";
import { FilterChips } from "@/components/discover/filter-chips";
import { EmptyState } from "@/components/discover/section";
import { CoverGrid, RankBoard, TabHeader } from "@/components/discover/tab-board";
import { PAIRING_FILTER_OPTIONS, type PairingFilter } from "@/lib/pairing";
import { NEW_CHARACTER_DAYS, rankCharacters, type RankingSort } from "@/lib/queries/characters";
import { withOpeningLines } from "@/lib/queries/home";
import { getCurrentUser } from "@/lib/session";

/** 랭킹 기간 → 집계 시간(시간 단위). null은 누적 */
const PERIOD_HOURS: Record<string, number | null> = {
  realtime: 3,
  day: 24,
  week: 24 * 7,
  month: 24 * 30,
  all: null,
};

const PERIOD_LABEL: Record<string, string> = {
  realtime: "실시간",
  day: "일간",
  week: "주간",
  month: "월간",
  all: "누적",
};

const SORT_OPTIONS = [
  { value: "chats", label: "대화량순" },
  { value: "likes", label: "좋아요순" },
  { value: "new", label: "최신순" },
];

/**
 * 랭킹 목록 (랭킹·신작 랭킹·BL·HL·GL 탭 공용).
 * defaultPeriod는 기간 칩의 첫 번째(쿼리 없음) 값이다.
 * pairing을 넘기면(BL·HL·GL 탭) 그 관계 장르로 고정하고 관계 장르 칩을 숨긴다. heading은 기본 제목·설명을 바꾼다.
 * 대화량순·좋아요순은 순위 목록(1~3위 대사 카드 + 명조 숫자 줄), 최신순은 표지 격자로 보여 준다 (components/discover/tab-board.tsx).
 */
export async function RankingView({
  basePath,
  params,
  newOnly,
  defaultPeriod,
  pairing,
  heading,
}: {
  basePath: string;
  params: Record<string, string>;
  newOnly: boolean;
  defaultPeriod: keyof typeof PERIOD_HOURS;
  pairing?: PairingFilter;
  heading?: { title: string; description: string };
}) {
  const period = params.period && params.period in PERIOD_HOURS ? params.period : defaultPeriod;
  const sort: RankingSort = params.sort === "likes" || params.sort === "new" ? params.sort : "chats";
  const ranked = sort !== "new";
  const viewer = await getCurrentUser();
  const items = await rankCharacters({
    viewer,
    hours: PERIOD_HOURS[period],
    sort,
    newOnly,
    pairing: pairing ?? params.pairing,
    limit: 60,
  });
  // 순위 목록은 소개 글 대신 대사 한 줄을 보여 준다 (홈 순위 섹션과 같다)
  const quoted = ranked && items.length ? await withOpeningLines(items) : null;

  const periodOptions = [defaultPeriod, ...Object.keys(PERIOD_HOURS).filter((p) => p !== defaultPeriod)].map((p) => ({
    value: p,
    label: PERIOD_LABEL[p],
  }));

  return (
    <div className="flex flex-col gap-6 pb-10 lg:gap-8">
      <TabHeader
        title={heading?.title ?? (newOnly ? "신작 랭킹" : "캐릭터 랭킹")}
        description={
          heading?.description ??
          (newOnly ? `공개한 지 ${NEW_CHARACTER_DAYS}일이 지나지 않은 캐릭터만 모았어요` : "지금 가장 많이 사랑받는 캐릭터예요")
        }
        aside={<RankingCriteria newOnly={newOnly} />}
      >
        <FilterChips variant="segmented" label="정렬" basePath={basePath} params={params} name="sort" options={SORT_OPTIONS} />
        {ranked && <FilterChips variant="segmented" label="기간" basePath={basePath} params={params} name="period" options={periodOptions} />}
        {!pairing && (
          <FilterChips variant="segmented" label="관계 장르" basePath={basePath} params={params} name="pairing" options={PAIRING_FILTER_OPTIONS} />
        )}
      </TabHeader>
      {!items.length ? (
        <EmptyState title="조건에 맞는 캐릭터가 없어요" />
      ) : quoted ? (
        <RankBoard items={quoted} extras={{ creator: true, metric: sort === "likes" ? "likes" : "chats", fresh: !newOnly }} />
      ) : (
        <CoverGrid items={items} />
      )}
    </div>
  );
}

/** '랭킹 기준' 안내 (JS 없이 열고 닫는 details) */
function RankingCriteria({ newOnly }: { newOnly: boolean }) {
  return (
    <details className="group relative text-xs">
      <summary className="flex h-8 cursor-pointer list-none items-center gap-1 rounded-full border border-border/70 bg-card px-3 text-muted-foreground shadow-sm transition hover:text-foreground [&::-webkit-details-marker]:hidden">
        <Info className="size-3.5" />
        랭킹 기준
      </summary>
      <div className="absolute right-0 z-20 mt-2 w-72 max-w-[calc(100vw-2rem)] rounded-2xl border border-border/70 bg-popover p-4 leading-relaxed text-muted-foreground shadow-xl">
        <ul className="flex list-disc flex-col gap-1.5 pl-4">
          <li>
            <b className="text-foreground">대화량순</b>은 기간 동안 사용자들이 보낸 메시지 수로 정해요. 실시간은 최근 3시간, 일간은
            24시간, 주간은 7일, 월간은 30일이에요.
          </li>
          <li>
            <b className="text-foreground">좋아요순</b>은 같은 기간에 새로 받은 좋아요 수로 정해요.
          </li>
          <li>기간 안의 기록이 같으면 누적 대화·좋아요가 많은 캐릭터가 앞에 와요.</li>
          <li>좋아요순에는 제작자 본인의 좋아요도 들어가요. 대화량순에서는 제작자 본인의 대화를 빼요.</li>
          <li>운영팀 계정의 대화와 좋아요는 집계에서 제외해요.</li>
          {newOnly && <li>신작은 처음 공개한 날로부터 {NEW_CHARACTER_DAYS}일 동안 신작 랭킹에 올라요.</li>}
          <li>순위는 접속할 때마다 새로 계산돼요. 비공개·심사 중·운영 조치된 캐릭터는 빠져요.</li>
        </ul>
      </div>
    </details>
  );
}
