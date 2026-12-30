import Link from "next/link";
import { cookies } from "next/headers";
import { withNext } from "@/components/auth/safe-next";
import { pickHeroes } from "@/components/home/hero-picks";
import { HomeHero } from "@/components/home/home-hero";
import { Button } from "@/components/ui/button";
import { POINT_NAME, SIGNUP_BONUS } from "@/lib/config";
import { GUEST_COOKIE, guestState } from "@/lib/guest/store";
import { PAIRING_COOKIE, resolvePairingFilter } from "@/lib/pairing";
import { getHomeSections } from "@/lib/queries/home";
import { openScenes } from "@/lib/queries/home-hero";
import { homeLineup, readHomeLineups } from "@/lib/queries/home-lineup";
import { homePicks } from "@/lib/queries/home-picks";
import { discoverSettings } from "@/lib/settings";

/** 대표 작품 하나. 홈(app/(main)/page.tsx)과 같은 후보에서 편성 순서로 고른다. */
async function firstHero(pairing: ReturnType<typeof resolvePairingFilter>) {
  const { home } = await readHomeLineups();
  const [lineup, picks, sections] = await Promise.all([homeLineup(null, pairing, home), homePicks(null, pairing), getHomeSections(null, pairing)]);
  const candidates = [...lineup.filter(c => !home.later.includes(c.id)), ...picks.works];
  return pickHeroes(candidates, await openScenes(candidates.map(c => c.id)), pairing,
    new Set(sections.flatMap(section => section.contestTag ?? []))).slice(0, 1);
}

/** 비회원이 채팅·마이를 눌렀을 때. 메뉴를 남긴 채 로그인하는 까닭 한 줄과, 가입 없이 대화해 볼 작품 하나를 둔다. */
export async function GuestGate({ reason, next }: { reason: string; next: string }) {
  const jar = await cookies();
  const [works, { left }, { signupBonusEnabled }] = await Promise.all([
    firstHero(resolvePairingFilter(jar.get(PAIRING_COOKIE)?.value, undefined)),
    guestState(jar.get(GUEST_COOKIE)?.value, ""),
    discoverSettings(),
  ]);
  return (
    <div className="flex w-full flex-col gap-4">
      <p className="break-keep text-muted-foreground">{reason}</p>
      <div className="flex gap-2">
        <Button asChild variant="outline" size="cta" className="flex-1 sm:flex-none">
          <Link href={withNext("/login", next)} prefetch={false}>로그인</Link>
        </Button>
        {/* 새 계정에는 보여 줄 목록이 없으므로 가입하면 홈에서 시작한다 */}
        <Button asChild variant="outline" size="cta" className="flex-1 sm:flex-none">
          <Link href="/signup" prefetch={false}>
            가입하기{signupBonusEnabled && <span className="text-sub text-muted-foreground">+{SIGNUP_BONUS.toLocaleString("ko-KR")}{POINT_NAME}</span>}
          </Link>
        </Button>
      </div>
      {/* 낮은 화면에서도 대화하기 버튼이 하단 메뉴 위에 보이도록 표지 높이를 줄인다 */}
      {works.length > 0 && <div className="mt-2"><HomeHero works={works} left={left} slideClassName="max-h-[clamp(17rem,calc(100svh-19.75rem),34rem)]" /></div>}
    </div>
  );
}
