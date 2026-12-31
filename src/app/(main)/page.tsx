import { Suspense, type ReactNode } from "react";
import Link from "next/link";
import { cookies } from "next/headers";
import { connection } from "next/server";
import { DevNoteStrip } from "@/components/dev-notes/dev-notes";
import { Campaigns } from "@/components/discover/banner-carousel";
import { RowSkeleton } from "@/components/discover/section";
import { StripBanners } from "@/components/discover/strip-banner";
import { AdHome } from "@/components/home/ad-home";
import { homeFeed, rowSpread } from "@/components/home/first-shelves";
import { pairingChips, pickHeroes } from "@/components/home/hero-picks";
import { HomeCatalog } from "@/components/home/home-catalog";
import { HomeHero } from "@/components/home/home-hero";
import { CoverRow, GuestResume, ResumeLine, SectionHead } from "@/components/home/home-sections";
import { PairingChips } from "@/components/home/pairing-chips";
import { AdultEntry, PublicCovers } from "@/components/home/public-covers";
import { CheckinButton } from "@/components/store/checkin-button";
import { Button } from "@/components/ui/button";
import { isChristmasAd } from "@/lib/ad-home";
import { latestDevNoteMemo } from "@/lib/dev-notes/data";
import { DEV_NOTE_STATS_DAYS } from "@/lib/dev-notes/shared";
import { HOME_PICK_SIZE, HOME_SECTION_MIN_ITEMS } from "@/lib/discover";
import { isNew } from "@/lib/format";
import { GUEST_COOKIE, guestResume, guestState } from "@/lib/guest/store";
import { PAIRING_COOKIE, resolvePairingFilter } from "@/lib/pairing";
import { getAdHome } from "@/lib/queries/ad-home";
import { listCharacters, rankCharacters } from "@/lib/queries/characters";
import { getBanners, getHomeSections, homePersonal, type HomeSection } from "@/lib/queries/home";
import { openScenes, pairingCounts } from "@/lib/queries/home-hero";
import { homeLineup, readHomeLineups } from "@/lib/queries/home-lineup";
import { homePicks } from "@/lib/queries/home-picks";
import { publicCovers } from "@/lib/queries/public-covers";
import { todayReward } from "@/lib/queries/wallet";
import { canSeeAdult, getCurrentUser } from "@/lib/session";
import { discoverSettings } from "@/lib/settings";

/** 가로 줄 하나에 두는 작품 수. 나머지는 전체보기로 잇는다 */
const ROW_SIZE = 15;
/** '새로 온 작품' 기간. 공개 주기가 길어도 줄이 비지 않게 넉넉히 둔다 */
const NEW_ROW_DAYS = 60;

export default function HomePage({ searchParams }: PageProps<"/">) {
  return (
    <div className="catalog-width flex flex-col">
      <Suspense fallback={<HomeSkeleton />}>
        <HomeContent searchParams={searchParams} />
      </Suspense>
    </div>
  );
}

type HomeQuery = Pick<PageProps<"/">, "searchParams">;

/** 최근 개발자 노트 한 줄. 업데이트가 한 달 넘게 없거나 노트를 못 읽으면 띄우지 않는다. */
async function LatestDevNote() {
  await connection();
  const note = await latestDevNoteMemo.get();
  if (!note || !isNew(note.publishedAt, DEV_NOTE_STATS_DAYS)) return null;
  return <DevNoteStrip note={note} />;
}

/** 순서가 뜻인 줄: 행사 편성과 'BL 인기 TOP'처럼 좋아요순을 내건 관계 줄 */
const ORDERED_KINDS = new Set(["contest", "boost", "bl", "hl", "gl"]);

/*
 * 위에서부터 관계 칩, 이어하기와 오늘 받을 출석, 대표 작품, 지금 인기, 새로 온 작품, 성인 작품, 편성한 줄, 모든 작품 순서다.
 * 관리자 '홈 캐릭터'의 첫 화면 순서는 대표와 모든 작품에, '홈 섹션'은 가로 줄에 쓴다.
 */
async function HomeContent({ searchParams }: HomeQuery) {
  const [viewer, cookieStore, settings, params, lineups] = await Promise.all([
    getCurrentUser(), cookies(), discoverSettings(), searchParams, readHomeLineups(),
  ]);
  const config = lineups.home;
  const token = cookieStore.get(GUEST_COOKIE)?.value;
  const pairing = resolvePairingFilter(cookieStore.get(PAIRING_COOKIE)?.value, viewer?.preferredPairing);
  const showAd = !viewer && isChristmasAd(params);
  const [sections, personal, trial, left, banners, strips, note, ad, lineup, picks, popular, recent, covers, adult, counts, reward] = await Promise.all([
    getHomeSections(viewer, pairing),
    viewer ? homePersonal(viewer, pairing, config.later) : null,
    viewer ? null : guestResume(token),
    viewer ? null : guestState(token, "").then(state => state.left),
    getBanners("hero"),
    getBanners("strip"),
    LatestDevNote(),
    showAd ? getAdHome(new Date()) : null,
    homeLineup(viewer, pairing, config),
    homePicks(viewer, pairing),
    // 순위 숫자가 전체보기의 주간 랭킹과 같도록 같은 기간과 관계 조건을 쓴다.
    rankCharacters({ viewer, hours: 7 * 24, pairing, limit: HOME_PICK_SIZE }),
    listCharacters({ viewer, preferPairing: pairing, publishedWithinDays: NEW_ROW_DAYS, sort: "new", limit: ROW_SIZE }),
    showAd ? [] : publicCovers(viewer, settings.adultContentVisible, { pairing }),
    settings.adultContentVisible && canSeeAdult(viewer)
      ? listCharacters({ viewer, adultOnly: true, preferPairing: pairing, sort: "popular", limit: ROW_SIZE }) : [],
    pairingCounts(viewer),
    viewer ? todayReward(viewer) : null,
  ]);

  const groups: HomeSection[] = [...sections];
  if (personal) groups.unshift(
    { id: "recommend", kind: "recommend", title: "오늘의 추천", items: personal.recommended },
    { id: "following", kind: "following", title: "팔로잉 제작자 신작", href: "/following", items: personal.following, rowOnly: true },
  );
  // 늘 두는 '지금 인기'·'새로 온 작품'과 뜻이 같은 편성은 순서 계산에만 쓰고 줄을 겹쳐 두지 않는다.
  const feed = homeFeed(groups, lineup, new Set(config.later), lineups, picks);
  const cards = (ids: string[]) => ids.map(id => feed.works.get(id)!);
  const boost = feed.shelves.find(shelf => shelf.id === "contest-boost")?.ids ?? [];
  const byId = new Map(recent.map(c => [c.id, c]));

  const candidates = [...lineup.filter(c => !config.later.includes(c.id)), ...picks.works];
  const picked = ad ? [] : pickHeroes(candidates, await openScenes(candidates.map(c => c.id)), pairing,
    new Set(sections.flatMap(section => section.contestTag ?? [])));
  // 바로 위 이어하기나 바로 아래 '지금 인기' 1위와 같은 작품은 대표의 끝으로 보낸다.
  const near = (work: { id: string }) => work.id === popular[0]?.id || work.id === personal?.resume?.characterId || !!trial?.path.includes(work.id);
  const heroes = [...picked.filter(work => !near(work)), ...picked.filter(near)];
  const rows = rowSpread();
  rows.keep(heroes.map(work => work.id));
  rows.keep(popular.map(c => c.id));
  const newest = rows.spread([...new Set([...boost, ...recent.map(c => c.id)])].slice(0, ROW_SIZE));
  const shelves = feed.shelves
    .filter(shelf => shelf.id !== "contest-boost" && !["popular", "new"].includes(shelf.kind))
    .map(shelf => {
      const ids = shelf.ids.slice(0, ROW_SIZE);
      return { ...shelf, ids: shelf.ranked || ORDERED_KINDS.has(shelf.kind) ? rows.keep(ids) : rows.spread(ids) };
    });
  const chips = <PairingChips value={pairing} options={pairingChips(counts, pairing)} />;
  // 심사한 표지가 없어도 인증 전 방문자가 성인 작품으로 갈 길은 남긴다. 인증하고 보기를 끈 계정에는 권하지 않는다.
  const adultRow = covers.length ? <PublicCovers items={covers} />
    : settings.adultContentVisible && !viewer?.adultVerifiedAt && !showAd ? <AdultEntry />
    : <CoverRow title="성인 작품" href="/adult" items={adult} />;

  if (!feed.ids.length) return <>{chips}{ad ? <AdHome ad={ad} /> : null}{covers.length ? adultRow : <HomeEmpty />}<HomeEnd strips={strips} note={note} /></>;
  return (
    <>
      {ad ? <div className="mb-2"><AdHome ad={ad} /></div> : <h1 className="sr-only">홈</h1>}
      <div className="pt-1 pb-2 lg:pt-0">{chips}</div>
      <div className="flex flex-col gap-2 pt-1 pb-3 empty:hidden sm:flex-row sm:items-center sm:gap-3">
        {personal?.resume ? <ResumeLine item={personal.resume} lead={personal.lead} /> : trial ? <GuestResume trial={trial} /> : null}
        {/* 받은 뒤에도 같은 자리에 결과가 남도록 회원에게는 늘 그린다 */}
        {viewer && <CheckinButton reward={reward} track="home_checkin" />}
      </div>
      <HomeHero works={heroes} left={left} />
      <div className="mt-[1.875rem] flex min-w-0 flex-col gap-[1.875rem] lg:mt-10 lg:gap-10">
        <CoverRow title="지금 인기" description="최근 7일 대화순 · 접속할 때마다 갱신" ranked items={popular} priority={!heroes.length}
          href={`/ranking?period=week${pairing === "all" ? "" : `&pairing=${pairing}`}`} />
        {newest.length >= HOME_SECTION_MIN_ITEMS && (
          <CoverRow title="새로 온 작품" href="/new?sort=new" items={newest.map(id => feed.works.get(id) ?? byId.get(id)!)} />
        )}
        {adultRow}
        <Campaigns banners={banners} />
        {shelves.map(shelf => (
          <CoverRow key={shelf.id} title={shelf.title} description={shelf.description} href={shelf.href} ranked={shelf.ranked} items={cards(shelf.ids)} />
        ))}
        <section aria-label="모든 작품" className="flex min-w-0 flex-col">
          <div className="mb-1 lg:mb-2"><SectionHead title="모든 작품" href="/tags" linkLabel="태그로 찾기" /></div>
          <HomeCatalog works={cards(feed.ids)} firstCount={feed.firstCount} />
        </section>
      </div>
      <HomeEnd strips={strips} note={note} />
    </>
  );
}

function HomeEnd({ strips, note }: { strips: Parameters<typeof StripBanners>[0]["banners"]; note: ReactNode }) {
  return (
    <div className="mt-10 flex flex-col gap-2">
      <StripBanners banners={strips} />
      {note && <div className="flex justify-end">{note}</div>}
      <p className="border-t pt-7 pb-8 text-center font-serif text-sm font-medium text-subtle">자꾸 아른거린다면, 아른</p>
    </div>
  );
}

function HomeSkeleton() {
  return (
    <div aria-busy className="flex min-h-dvh flex-col">
      <div className="flex h-14 items-center gap-2 lg:h-[3.25rem]">
        {["w-14", "w-12", "w-12"].map((width, i) => <div key={i} className={`h-9 animate-pulse rounded-full bg-muted ${width}`} />)}
      </div>
      <div className="-mx-[var(--catalog-gutter)] aspect-[5/6] max-h-[34rem] animate-pulse bg-muted sm:mx-0 sm:aspect-auto sm:h-[21.25rem] sm:rounded-card lg:h-[25rem]" />
      <div className="mt-[3.75rem] flex flex-col gap-[1.875rem] lg:mt-[4.375rem] lg:gap-10"><RowSkeleton /><RowSkeleton /></div>
    </div>
  );
}

function HomeEmpty() {
  return (
    <div className="flex flex-col items-center gap-2 py-20 text-center">
      <p className="font-semibold">아직 보여 드릴 작품이 없어요</p>
      <Button asChild size="cta" className="mt-2"><Link href="/create">캐릭터 만들기</Link></Button>
    </div>
  );
}
