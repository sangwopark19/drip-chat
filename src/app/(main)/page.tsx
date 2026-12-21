import { Suspense, type ReactNode } from "react";
import Link from "next/link";
import { cookies } from "next/headers";
import { connection } from "next/server";
import { ShieldCheck } from "lucide-react";
import { DevNoteStrip } from "@/components/dev-notes/dev-notes";
import { Campaigns } from "@/components/discover/banner-carousel";
import { DiscoverTabs } from "@/components/discover/discover-tabs";
import { PairingPreferenceDialog, PairingSwitch } from "@/components/discover/pairing-preference";
import { RowSkeleton } from "@/components/discover/section";
import { StripBanners } from "@/components/discover/strip-banner";
import { AdHome } from "@/components/home/ad-home";
import { RomancePicks } from "@/components/home/romance-picks";
import { mobilePopularOmissions } from "@/components/home/first-shelves";
import { CoverRow, ResumeRow } from "@/components/home/home-sections";
import { isChristmasAd } from "@/lib/ad-home";
import { latestDevNoteMemo } from "@/lib/dev-notes/data";
import { DEV_NOTE_STATS_DAYS } from "@/lib/dev-notes/shared";
import { homeSerif } from "@/lib/fonts";
import { isNew } from "@/lib/format";
import { PAIRING_COOKIE, resolvePairingFilter, shouldAskPairing } from "@/lib/pairing";
import { getAdHome } from "@/lib/queries/ad-home";
import { getBanners, getHomeSections, homePersonal } from "@/lib/queries/home";
import { canSeeAdult, getCurrentUser } from "@/lib/session";
import { isAdultContentVisible } from "@/lib/settings";
import { cn } from "@/lib/utils";

export default function HomePage({ searchParams }: PageProps<"/">) {
  return (
    <div className={cn(homeSerif.variable, "catalog-width flex flex-col pb-8")}>
      <Suspense fallback={<div className="flex min-h-dvh flex-col gap-8"><DiscoverTabs /><RowSkeleton /><RowSkeleton /></div>}>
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
  const [viewer, cookieStore, adultVisible] = await Promise.all([
    getCurrentUser(), cookies(), isAdultContentVisible(),
  ]);
  const saved = cookieStore.get(PAIRING_COOKIE)?.value;
  const pairing = resolvePairingFilter(saved, viewer?.preferredPairing);
  const showAd = !viewer && isChristmasAd(await searchParams);
  const [sections, personal, banners, strips, note, ad, picks] = await Promise.all([
    getHomeSections(viewer, pairing),
    viewer ? homePersonal(viewer, pairing) : null,
    getBanners("hero"),
    getBanners("strip"),
    LatestDevNote(),
    showAd ? getAdHome(new Date()) : null,
    showAd ? null : RomancePicks({ viewer, pairing }),
  ]);

  // 순서와 필터는 조회 결과를 따른다. 광고 전용 진입은 별도로 유지한다.
  const rows: ReactNode[] = [];
  const omit = mobilePopularOmissions(sections, { signedIn: Boolean(viewer), ad: Boolean(ad) });
  const shelves = sections.map((s, index) => (
    <CoverRow key={s.id} title={s.title} description={s.description} href={s.href} items={s.items}
      mobileOmit={index === 1 ? omit : undefined} ranked={s.ranked} liked={s.liked} priority={!personal?.recommended.length && s === sections[0] && !ad} />
  ));
  if (personal?.recommended.length) {
    rows.push(<CoverRow key="recommend" title="오늘의 추천" items={personal.recommended} priority />);
  }
  rows.push(...shelves.slice(0, 2));
  if (picks) rows.push(picks);
  if (strips.length) rows.push(<StripBanners key="strip" banners={strips} />);
  if (personal?.liked.length) rows.push(<CoverRow key="liked" title="내가 찜한 캐릭터" href="/likes" items={personal.liked} liked />);
  if (personal?.following.length) rows.push(<CoverRow key="following" title="팔로잉 제작자 신작" href="/following" items={personal.following} />);
  rows.push(...shelves.slice(2));

  const recent = personal?.resumes.length ? personal.resumes : null;
  const hasWorks = shelves.length > 0 || Boolean(picks || personal?.recommended.length || personal?.liked.length || personal?.following.length);
  return (
    <div data-home-works>
      {hasWorks && !ad && shouldAskPairing(saved, viewer?.preferredPairing) && <PairingPreferenceDialog />}
      <div className="flex items-center gap-2 border-b border-border/70 lg:gap-5 [&>div]:border-0">
        {adultVisible && !canSeeAdult(viewer) && (
          <Link href="/settings/safety" aria-label="세이프티 적용 중" title="세이프티 필터 적용 중"
            className="flex h-11 shrink-0 items-center gap-1.5 text-sm text-muted-foreground lg:order-last">
            <ShieldCheck className="size-5 text-emerald-400" />
            <span className="hidden lg:inline">세이프티 적용 중</span>
          </Link>
        )}
        <DiscoverTabs />
        <PairingSwitch value={pairing} />
      </div>
      {ad && <div className="pt-5"><AdHome ad={ad} /></div>}
      {recent && <div className="pt-3.5 lg:pt-5"><ResumeRow items={recent} /></div>}
      <div className={cn("flex flex-col gap-7 lg:gap-10", recent ? "pt-4 lg:pt-6" : "pt-5 lg:pt-[30px]")}>
        {rows[0]}
        {(banners.length > 0 || note) && (
          <div className="-my-1 flex min-h-[52px] items-center justify-between gap-3 border-y border-border/75 lg:-my-2 lg:min-h-14">
            <Campaigns banners={banners} />
            {note}
          </div>
        )}
        {rows.slice(1)}
        {!recent && !hasWorks && <HomeEmpty />}
        <p className="mt-4 border-t pt-10 text-center font-serif font-medium text-muted-foreground">자꾸 아른거린다면, 아른</p>
      </div>
    </div>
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
