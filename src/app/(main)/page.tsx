import { Suspense } from "react";
import Link from "next/link";
import { cookies } from "next/headers";
import { connection } from "next/server";
import { DevNoteStrip } from "@/components/dev-notes/dev-notes";
import { Campaigns } from "@/components/discover/banner-carousel";
import { HomeLinks } from "@/components/layout/bottom-nav";
import { PairingPreferenceDialog, PairingSwitch } from "@/components/discover/pairing-preference";
import { RowSkeleton } from "@/components/discover/section";
import { StripBanners } from "@/components/discover/strip-banner";
import { AdHome } from "@/components/home/ad-home";
import { PublicCovers } from "@/components/home/public-covers";
import { publicCovers } from "@/lib/queries/public-covers";
import { homePicks } from "@/lib/queries/home-picks";
import { HomeCatalog } from "@/components/home/home-catalog";
import { homeFeed } from "@/components/home/first-shelves";
import { GuestResume, ResumeRow } from "@/components/home/home-sections";
import { isChristmasAd } from "@/lib/ad-home";
import { GUEST_COOKIE, guestResume } from "@/lib/guest/store";
import { latestDevNoteMemo } from "@/lib/dev-notes/data";
import { DEV_NOTE_STATS_DAYS } from "@/lib/dev-notes/shared";
import { homeSerif } from "@/lib/fonts";
import { isNew } from "@/lib/format";
import { PAIRING_COOKIE, resolvePairingFilter, shouldAskPairing } from "@/lib/pairing";
import { getAdHome } from "@/lib/queries/ad-home";
import { homeLineup, readHomeLineups } from "@/lib/queries/home-lineup";
import { currentHomeSources, getBanners, getHomeSections, homePersonal, type HomeSection } from "@/lib/queries/home";
import { getCurrentUser } from "@/lib/session";
import { discoverSettings } from "@/lib/settings";
import { discoverTabs, pinnedTagOf } from "@/lib/discover";
import { listCharacters } from "@/lib/queries/characters";
import { cn } from "@/lib/utils";

export default function HomePage({ searchParams }: PageProps<"/">) {
  return (
    <div className={cn(homeSerif.variable, "catalog-width flex flex-col pb-8 lg:pt-2")}>
      <Suspense fallback={<div className="flex min-h-dvh flex-col gap-8"><RowSkeleton /><RowSkeleton /></div>}>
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

async function HomeContent({ searchParams }: HomeQuery) {
  const [viewer, cookieStore, settings, params, lineups] = await Promise.all([
    getCurrentUser(), cookies(), discoverSettings(), searchParams, readHomeLineups(),
  ]);
  const config = lineups.home;
  const saved = cookieStore.get(PAIRING_COOKIE)?.value;
  const pairing = resolvePairingFilter(saved, viewer?.preferredPairing);
  const showAd = !viewer && isChristmasAd(params);
  const [sections, personal, trial, banners, strips, note, ad, romance, lineup, covers, picks, sources] = await Promise.all([
    getHomeSections(viewer, pairing),
    viewer ? homePersonal(viewer, pairing, config.later) : null,
    viewer ? null : guestResume(cookieStore.get(GUEST_COOKIE)?.value),
    getBanners("hero"),
    getBanners("strip"),
    LatestDevNote(),
    showAd ? getAdHome(new Date()) : null,
    showAd ? [] : listCharacters({ viewer, unpairedOnly: true, romanceOnly: true, sort: "new", limit: 8 }),
    homeLineup(viewer, pairing, config),
    showAd ? [] : publicCovers(viewer, settings.adultContentVisible, { pairing }),
    homePicks(viewer, pairing),
    currentHomeSources(),
  ]);
  const groups: HomeSection[] = [];
  if (personal) groups.push({ id: "recommend", kind: "recommend", title: "오늘의 추천", items: personal.recommended });
  groups.push(...sections);
  if (romance.length) groups.push({
    id: "romance", kind: "romance", title: "관계 미지정 로맨스", items: romance,
    href: "/romance?pairing=none", description: "BL·HL·GL을 따로 정하지 않은 로맨스와 로판이에요.",
  });
  if (personal) {
    groups.push(
      { id: "liked", kind: "liked", title: "내가 찜한 캐릭터", href: "/likes", items: personal.liked, liked: true },
      { id: "following", kind: "following", title: "팔로잉 제작자 신작", href: "/following", items: personal.following },
    );
  }
  // 인증 전에는 19세 작품을 심사한 표지로만 소개한다. 전체와 그 작품이 속한 필터에 같은 줄을 둔다.
  const coverRows: Record<string, React.ReactNode> = { "": <PublicCovers items={covers} /> };
  for (const { id, kind, contestSlug } of groups) {
    const ids = kind === "boost" ? sources.candidates.boost
      : kind === "contest" ? sources.featured.find(f => f.slug === contestSlug)?.ids : undefined;
    const items = covers.filter(cover => kind === "exclusive" ? cover.isExclusive : ids?.includes(cover.id));
    if (items.length) coverRows[id] = <PublicCovers items={items} />;
  }
  const feed = homeFeed(groups, lineup, new Set(config.later), lineups, picks, new Set(Object.keys(coverRows)));
  const hasWorks = feed.ids.length > 0 || feed.filters.some(filter => filter.ids.length);
  const tabs = discoverTabs(pinnedTagOf(settings.pinnedTag), { adult: settings.adultContentVisible });
  const controls = (
    <div className="flex shrink-0 items-center">
      {settings.adultContentVisible && (
        <Link href="/adult" prefetch={false} aria-label="19세 이상 성인작" title="성인작"
          className="flex min-h-11 min-w-11 items-center justify-center gap-1.5 rounded-full px-1.5 text-sm font-semibold hover:bg-muted">
          <span className="grid size-6 place-items-center rounded-full border-2 border-red-600 bg-white text-xs font-black text-black">19</span>
          <span className="hidden min-[370px]:inline">성인작</span>
        </Link>
      )}
      <PairingSwitch value={pairing} tabs={tabs} />
    </div>
  );

  return (
    <div data-home-works>
      {hasWorks && !ad && shouldAskPairing(saved, viewer?.preferredPairing) && <PairingPreferenceDialog />}
      <div className="mb-1 flex items-center justify-between lg:hidden">
        <HomeLinks />
        {controls}
      </div>
      {ad && <div className="mb-4"><AdHome ad={ad} /></div>}
      {personal?.resumes.length ? <div className="mb-4"><ResumeRow items={personal.resumes} lead={personal.lead} /></div> : null}
      {trial && <div className="mb-4"><GuestResume trial={trial} /></div>}
      <Campaigns banners={banners} />
      {hasWorks ? (
        <HomeCatalog feed={feed} controls={controls} covers={coverRows} />
      ) : (
        <>
          <div className="hidden justify-end lg:flex">{controls}</div>
          {covers.length ? <PublicCovers items={covers} /> : <HomeEmpty />}
        </>
      )}
      {strips.length > 0 && <StripBanners banners={strips} />}
      {note && <div className="flex justify-end pt-2">{note}</div>}
      <p className="mt-6 border-t pt-8 text-center font-serif font-medium text-muted-foreground">자꾸 아른거린다면, 아른</p>
    </div>
  );
}

function HomeEmpty() {
  return (
    <div className="flex flex-col items-center gap-2 py-20 text-center">
      <p className="font-semibold">아직 보여 드릴 캐릭터가 없어요</p>
      <p className="text-sm text-muted-foreground">첫 캐릭터의 주인공이 되어 보세요.</p>
      <Link href="/create" className="bg-brand mt-2 rounded-full px-4 py-2 text-sm font-semibold text-white">
        캐릭터 만들기
      </Link>
    </div>
  );
}
