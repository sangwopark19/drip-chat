import { Suspense, type ReactNode } from "react";
import Link from "next/link";
import { cookies } from "next/headers";
import { connection } from "next/server";
import { Shuffle, ShieldCheck } from "lucide-react";
import { DevNoteStrip } from "@/components/dev-notes/dev-notes";
import { BannerCarousel } from "@/components/discover/banner-carousel";
import { DiscoverTabs } from "@/components/discover/discover-tabs";
import { HomeIntro } from "@/components/discover/home-intro";
import { PairingSwitch } from "@/components/discover/pairing-preference";
import { PopupBanner } from "@/components/discover/popup-banner";
import { CharacterRow, RowSkeleton } from "@/components/discover/section";
import { StripBanners } from "@/components/discover/strip-banner";
import { Skeleton } from "@/components/ui/skeleton";
import { latestDevNoteMemo } from "@/lib/dev-notes/data";
import { DEV_NOTE_STATS_DAYS } from "@/lib/dev-notes/shared";
import { isNew } from "@/lib/format";
import { PAIRING_COOKIE, resolvePairingFilter } from "@/lib/pairing";
import type { CharacterCardData } from "@/lib/queries/characters";
import { getBanners, getHomeSections, personalSections } from "@/lib/queries/home";
import { canSeeAdult, getCurrentUser } from "@/lib/session";
import { isAdultContentVisible } from "@/lib/settings";

export default function HomePage() {
  return (
    <div className="mx-auto flex w-full max-w-6xl flex-col gap-5 px-4 py-5 sm:px-6">
      <Suspense fallback={<Skeleton className="aspect-[2.4/1] w-full rounded-2xl sm:aspect-[3.2/1]" />}>
        <HeroBanners />
      </Suspense>
      <Suspense fallback={null}>
        <LatestDevNote />
      </Suspense>
      <DiscoverTabs />
      <Suspense
        fallback={
          <div className="flex flex-col gap-8">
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

async function HeroBanners() {
  const rows = await getBanners("hero");
  return <BannerCarousel banners={rows} />;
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

  const [sections, personal, strips, popups] = await Promise.all([
    getHomeSections(viewer, pairing),
    viewer ? personalSections(viewer, pairing) : Promise.resolve(null),
    getBanners("strip"),
    getBanners("popup"),
  ]);

  const rows: ReactNode[] = [];
  let characterRows = 0;
  const add = (
    key: string,
    title: string,
    items: CharacterCardData[],
    extra: { href?: string; description?: string; liked?: boolean; ranked?: boolean } = {},
  ) => {
    if (!items.length) return;
    characterRows += 1;
    rows.push(<CharacterRow key={key} title={title} items={items} {...extra} />);
  };

  if (personal) {
    add("recent", "최근 대화한 캐릭터", personal.recent, { href: "/chats" });
    add("recommend", `${viewer!.name}님을 위한 추천`, personal.recommended, {
      description: "최근 대화한 캐릭터와 비슷한 분위기의 인기 캐릭터예요",
    });
  }
  const sectionRow = (s: (typeof sections)[number]) => add(s.id, s.title, s.items, { href: s.href, description: s.description, ranked: s.ranked });
  for (const s of sections.slice(0, 2)) sectionRow(s);
  if (strips.length) rows.push(<StripBanners key="strip" banners={strips} />);
  if (personal) {
    add("liked", "내가 찜한 캐릭터", personal.liked, { href: "/likes", liked: true });
    add("following", "팔로잉 제작자 신작", personal.following, { href: "/following" });
  }
  for (const s of sections.slice(2)) sectionRow(s);

  return (
    <div className="flex flex-col gap-9 pb-10">
      <HomeIntro askPairing={!saved} />
      {/* 첫 방문(관계 장르 선택 중)에는 팝업을 띄우지 않는다 */}
      <PopupBanner banners={popups} enabled={Boolean(saved)} />
      <div className="-mb-5 flex flex-wrap items-center justify-between gap-2">
        {/* 세이프티 배지는 성인 콘텐츠가 걸러지고 있음을 알리므로, 사이트가 성인 콘텐츠를 숨기는 중에는 보이지 않는다 */}
        {!adultVisible || canSeeAdult(viewer) ? <span /> : <SafetyBadge />}
        <div className="ml-auto flex items-center gap-2">
          {/* 라우트 핸들러로 리다이렉트하므로 전체 페이지 이동을 쓴다 */}
          <a
            href="/random"
            className="flex h-8 items-center gap-1.5 rounded-full bg-muted px-3 text-xs font-medium text-muted-foreground transition hover:text-foreground"
          >
            <Shuffle className="size-3.5" />
            랜덤 캐릭터
          </a>
          <PairingSwitch value={pairing} />
        </div>
      </div>
      {characterRows ? rows : <HomeEmpty />}
    </div>
  );
}

function SafetyBadge() {
  return (
    <Link
      href="/settings/safety"
      className="flex h-8 items-center gap-1.5 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-3 text-xs font-medium text-emerald-400 transition hover:bg-emerald-500/15"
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
