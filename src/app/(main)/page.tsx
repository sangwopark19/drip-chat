import { cache, Suspense, type ReactNode } from "react";
import Link from "next/link";
import { cookies } from "next/headers";
import { connection } from "next/server";
import { Shuffle, ShieldCheck } from "lucide-react";
import { DevNoteStrip } from "@/components/dev-notes/dev-notes";
import { BannerCarousel } from "@/components/discover/banner-carousel";
import { DiscoverTabs } from "@/components/discover/discover-tabs";
import { PairingPreferenceDialog, PairingSwitch } from "@/components/discover/pairing-preference";
import { RowSkeleton } from "@/components/discover/section";
import { StripBanners } from "@/components/discover/strip-banner";
import { AdHome } from "@/components/home/ad-home";
import { CoverRow, LikedRow, QuotePicks, RankList, ResumeRow } from "@/components/home/home-sections";
import { Skeleton } from "@/components/ui/skeleton";
import { isChristmasAd } from "@/lib/ad-home";
import { latestDevNoteMemo } from "@/lib/dev-notes/data";
import { DEV_NOTE_STATS_DAYS } from "@/lib/dev-notes/shared";
import { homeSerif } from "@/lib/fonts";
import { isNew } from "@/lib/format";
import { PAIRING_COOKIE, resolvePairingFilter, shouldAskPairing } from "@/lib/pairing";
import { getAdHome } from "@/lib/queries/ad-home";
import { getBanners, getHomeSections, homePersonal, withOpeningLines, type HomeSection } from "@/lib/queries/home";
import { canSeeAdult, getCurrentUser } from "@/lib/session";
import { isAdultContentVisible } from "@/lib/settings";
import { cn } from "@/lib/utils";

/*
 * 홈. 섹션마다 하는 일에 맞는 모양을 쓴다 (components/home/home-sections.tsx):
 * 최근 대화 = 이어하기 카드, 추천 = 대사 카드, 순위 = 세로 목록, 그 밖의 섹션 = 표지 줄, 찜 = 작은 칩.
 * 탐색 탭은 다른 탭 화면(BL·랭킹 …)과 같은 자리에 오도록 배너 위에 둔다.
 */
export default function HomePage({ searchParams }: PageProps<"/">) {
  return (
    <div className={cn(homeSerif.variable, "mx-auto flex w-full max-w-6xl flex-col gap-4 px-4 pb-5 sm:gap-5 sm:px-6 sm:pt-5")}>
      <Suspense fallback={null}>
        <FirstVisit searchParams={searchParams} />
      </Suspense>
      <Suspense fallback={null}>
        <LatestDevNote />
      </Suspense>
      <DiscoverTabs />
      <Suspense fallback={<Skeleton className="aspect-[2.2/1] w-full rounded-2xl sm:aspect-[3.2/1] lg:rounded-3xl" />}>
        <HeroBanners searchParams={searchParams} />
      </Suspense>
      <Suspense
        fallback={
          <div className="flex flex-col gap-10">
            <RowSkeleton />
            <RowSkeleton />
          </div>
        }
      >
        <HomeContent />
      </Suspense>
    </div>
  );
}

type HomeQuery = Pick<PageProps<"/">, "searchParams">;

// 홈 상단과 첫 방문 안내는 요청 안에서만 같은 결과를 쓴다. 광고 외에는 작품·행사·보너스를 따로 읽지 않는다.
const adForGuest = cache(async (searchParams: HomeQuery["searchParams"]) => {
  if (!isChristmasAd(await searchParams) || await getCurrentUser()) return null;
  return getAdHome(new Date());
});

/** 추천 목록을 기다리지 않고 취향을 묻는다. 광고로 들어온 비회원에게는 작품의 첫 장면을 먼저 보여 준다. */
async function FirstVisit({ searchParams }: HomeQuery) {
  const [cookieStore, viewer, ad] = await Promise.all([cookies(), getCurrentUser(), adForGuest(searchParams)]);
  if (ad || !shouldAskPairing(cookieStore.get(PAIRING_COOKIE)?.value, viewer?.preferredPairing)) return null;
  return <PairingPreferenceDialog />;
}

async function HeroBanners({ searchParams }: HomeQuery) {
  const [rows, ad] = await Promise.all([getBanners("hero"), adForGuest(searchParams)]);
  return (
    <>
      {ad && <AdHome ad={ad} />}
      <BannerCarousel banners={rows} />
    </>
  );
}

/** 최근 개발자 노트 한 줄. 업데이트가 한 달 넘게 없거나 노트를 못 읽으면 띄우지 않는다. */
async function LatestDevNote() {
  await connection();
  const note = await latestDevNoteMemo.get();
  if (!note || !isNew(note.publishedAt, DEV_NOTE_STATS_DAYS)) return null;
  return <DevNoteStrip note={note} />;
}

async function HomeContent() {
  const [viewer, cookieStore, adultVisible] = await Promise.all([getCurrentUser(), cookies(), isAdultContentVisible()]);
  const saved = cookieStore.get(PAIRING_COOKIE)?.value;
  const pairing = resolvePairingFilter(saved, viewer?.preferredPairing);

  const [sections, personal, strips] = await Promise.all([
    getHomeSections(viewer, pairing),
    viewer ? homePersonal(viewer, pairing) : Promise.resolve(null),
    getBanners("strip"),
  ]);
  // 순위 섹션은 소개 글 대신 대사 한 줄을 보여 준다. 대사는 순위 섹션의 카드에만 붙인다.
  const sectionRows = await Promise.all(sections.map(sectionRow));

  const rows: ReactNode[] = [];
  // 띠 배너는 세지 않는다: 캐릭터 섹션이 하나도 없으면 빈 화면 안내를 보여 준다.
  let characterRows = 0;
  const add = (row: ReactNode) => {
    characterRows += 1;
    rows.push(row);
  };
  if (personal?.resumes.length) add(<ResumeRow key="recent" items={personal.resumes} />);
  if (personal?.recommended.length) {
    add(
      <QuotePicks
        key="recommend"
        title={`${viewer!.name}님을 위한 추천`}
        description="최근 대화한 캐릭터와 비슷한 분위기의 인기 캐릭터예요"
        items={personal.recommended}
      />,
    );
  }
  sectionRows.slice(0, 2).forEach(add);
  if (strips.length) rows.push(<StripBanners key="strip" banners={strips} />);
  if (personal?.liked.length) add(<LikedRow key="liked" items={personal.liked} />);
  if (personal?.following.length) {
    add(<CoverRow key="following" title="팔로잉 제작자 신작" href="/following" items={personal.following} />);
  }
  sectionRows.slice(2).forEach(add);
  const hasCharacters = characterRows > 0;

  return (
    <div className="flex flex-col gap-10 pb-6 lg:gap-14">
      {/* 좁은 화면: 랜덤 캐릭터와 장르 전환이 한 줄, 세이프티 배지는 그 아랫줄. 넓은 화면: 배지가 랜덤 캐릭터 옆으로 올라온다 */}
      <div className="-mb-4 flex flex-wrap items-center gap-2 lg:-mb-6">
        {/* 라우트 핸들러로 리다이렉트하므로 전체 페이지 이동을 쓴다 */}
        <a
          href="/random"
          className="flex h-8 items-center gap-1.5 rounded-full border border-border/70 bg-card px-3 text-xs font-medium text-muted-foreground shadow-sm transition hover:text-foreground lg:h-9 lg:px-4 lg:text-sm"
        >
          <Shuffle className="size-3.5 lg:size-4" />
          랜덤 캐릭터
        </a>
        <div className="order-1 ml-auto">
          <PairingSwitch value={pairing} />
        </div>
        {/* 세이프티 배지는 성인 콘텐츠가 걸러지고 있음을 알리므로, 사이트가 성인 콘텐츠를 숨기는 중에는 보이지 않는다 */}
        {adultVisible && !canSeeAdult(viewer) && (
          <div className="order-2 max-sm:basis-full sm:order-none">
            <SafetyBadge />
          </div>
        )}
      </div>
      {hasCharacters ? rows : <HomeEmpty />}
      {hasCharacters && (
        <p className="pt-2 text-center text-xs tracking-[0.2em] text-muted-foreground/60 lg:pt-6 lg:text-[13px]">자꾸 아른거린다면, 아른</p>
      )}
    </div>
  );
}

/** 운영자 섹션 하나를 모양에 맞는 줄로 그린다: 순위 섹션은 세로 목록, 나머지는 표지 줄 */
async function sectionRow(s: HomeSection) {
  if (s.ranked) {
    return <RankList key={s.id} title={s.title} description={s.description} href={s.href} items={await withOpeningLines(s.items)} />;
  }
  return <CoverRow key={s.id} title={s.title} description={s.description} href={s.href} items={s.items} />;
}

function SafetyBadge() {
  return (
    <Link
      href="/settings/safety"
      className="inline-flex h-8 items-center gap-1.5 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-3 text-xs font-medium text-emerald-400 transition hover:bg-emerald-500/15 lg:h-9"
    >
      <ShieldCheck className="size-3.5" />
      세이프티 필터 적용 중
    </Link>
  );
}

function HomeEmpty() {
  return (
    <div className="flex flex-col items-center gap-2 py-20 text-center">
      <p className="font-semibold">아직 보여 드릴 캐릭터가 없어요</p>
      <p className="text-sm text-muted-foreground">첫 캐릭터의 주인공이 되어 보세요.</p>
      <Link href="/character/new" className="bg-brand mt-2 rounded-full px-4 py-2 text-sm font-semibold text-white">
        캐릭터 만들기
      </Link>
    </div>
  );
}
