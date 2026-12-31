import { Suspense } from "react";
import type { Metadata } from "next";
import { cookies } from "next/headers";
import { Award, Bell, BookUser, Crown, FileText, Gem, Gift, Globe, Heart, ImagePlus, LifeBuoy, Megaphone, MessageCircleMore, MessagesSquare, MoonStar, NotebookText, PartyPopper, Shield, Sparkles, Star, Ticket, UserPlus, UsersRound } from "lucide-react";
import { GuestGate } from "@/components/chats/guest-gate";
import { GuestTrial } from "@/components/chats/guest-trial";
import { RowSkeleton } from "@/components/discover/section";
import { CoverRow, ResumeRow } from "@/components/home/home-sections";
import { ThemeMenu } from "@/components/layout/theme-menu";
import { companyEmail } from "@/components/legal/company";
import { LogoutButton } from "@/components/me/logout-button";
import { CrownCard, MenuGroup, ProfileLine, type MeLink } from "@/components/me/me-sections";
import { Skeleton } from "@/components/ui/skeleton";
import { InstallRow } from "@/components/web-app/install";
import { findBadge } from "@/lib/badges";
import { tierInfo } from "@/lib/club-tiers";
import { STAR_NAME } from "@/lib/config";
import { gradeInfo } from "@/lib/creator";
import { DISCORD_INVITE } from "@/lib/feedback/options";
import { fortuneAccess } from "@/lib/fortune/access";
import { getSajuProfile } from "@/lib/fortune/profile";
import { GUEST_COOKIE, guestResume } from "@/lib/guest/store";
import { donationsHref, showsCreatorTools } from "@/lib/me-menu";
import { PAIRING_COOKIE, resolvePairingFilter } from "@/lib/pairing";
import { getWallet } from "@/lib/points";
import { listLikedCharacters } from "@/lib/queries/characters";
import { countMyWork } from "@/lib/queries/creator";
import { firstChatPicks, recentResumes } from "@/lib/queries/home";
import { todayReward } from "@/lib/queries/wallet";
import { getCurrentUser, requireUser } from "@/lib/session";

export const metadata: Metadata = { title: "마이페이지" };

/*
 * 마이페이지. 위에서부터 프로필, 크라운과 오늘 받을 출석, 하던 대화, 관심 캐릭터, 메뉴 묶음이다.
 * 메뉴는 독자가 쓰는 것, 제작, 안내 순서이고, 제작자에게는 제작이 먼저 온다. 머리줄에 늘 있는 충전·알림함은 되풀이하지 않는다.
 * 제작자 수익과 받은 후원은 만든 작품·임시 저장·등급·플로린 중 하나라도 있을 때만 보인다 (lib/me-menu.ts).
 */
export default function MePage() {
  return (
    <div className="catalog-width flex flex-col gap-3 pt-4 pb-16 lg:pt-6">
      <h1 className="flex min-h-11 items-center text-page font-bold">마이</h1>
      <Suspense fallback={<MeSkeleton />}>
        <MeContent />
      </Suspense>
    </div>
  );
}

async function MeContent() {
  const jar = await cookies();
  if (!(await getCurrentUser())) {
    const trial = await guestResume(jar.get(GUEST_COOKIE)?.value);
    if (trial) return <GuestTrial trial={trial} />;
    // 탈퇴 대기 중인 계정은 틀의 WithdrawalGate가 대기 화면으로 보낸다.
    return <GuestGate reason="로그인하면 크라운과 관심 캐릭터가 보여요." next="/me" />;
  }
  const me = await requireUser("/me");
  const [wallet, work, resumes, liked, saju, fortune, reward] = await Promise.all([
    getWallet(me.id),
    countMyWork(me.id),
    recentResumes(me, 12),
    listLikedCharacters(me, 12),
    getSajuProfile(me.id),
    fortuneAccess(),
    todayReward(me),
  ]);
  // 대화도 찜도 없으면 그 자리에 첫 대화로 권할 작품을 둔다.
  const picks = resumes.length || liked.length ? []
    : await firstChatPicks(me, resolvePairingFilter(jar.get(PAIRING_COOKIE)?.value, me.preferredPairing));
  const badge = findBadge(me.representativeBadge);
  const grade = gradeInfo(me.creatorGrade);
  const gradeLabel = grade.id === "none" ? null : grade.label;
  const creator = showsCreatorTools({ ...work, grade: me.creatorGrade, stars: me.stars });
  const support = process.env.NEXT_PUBLIC_SUPPORT_EMAIL || companyEmail();

  const reading: MeLink[] = [
    ...(liked.length ? [] : [{ href: "/likes", label: "관심 캐릭터", icon: Heart }]),
    { href: "/following", label: "팔로잉", icon: UserPlus },
    { href: "/me/personas", label: "페르소나", icon: UsersRound },
    { href: "/store?tab=rewards", label: "쿠폰·친구 초대", icon: Ticket },
    // 결제 등급은 본인에게만 보인다 (정책안 v2.8 원칙)
    { href: "/me/club", label: "아른 클럽", icon: Gem, value: tierInfo(me.clubTier).label },
    { href: "/settings/notifications", label: "알림 설정", icon: Bell },
    // 제작자의 후원 내역은 받은 후원이 먼저라 '제작'에 둔다
    ...(creator ? [] : [{ href: donationsHref(false), label: "후원 내역", icon: Gift }]),
    { href: "/badges", label: "활동 배지", icon: Award, value: badge?.emoji },
    // 새해 운세 기간이거나 저장한 사주가 있을 때만 보인다
    ...(saju || fortune.usable ? [{ href: "/me/saju", label: "내 사주", icon: MoonStar }] : []),
  ];
  const making: MeLink[] = [
    { href: "/my/characters", label: "내 작품", icon: Sparkles, value: work.characters ? `${work.characters.toLocaleString()}개` : undefined },
    { href: "/my/worlds", label: "내 세계관", icon: Globe },
    { href: "/ai-image", label: "AI 이미지", icon: ImagePlus },
    { href: "/creator-club", label: "제작자 클럽", icon: Crown, value: gradeLabel ?? undefined },
    ...(creator ? [
      { href: "/me/earnings", label: "수익·정산", icon: Star, value: `${me.stars.toLocaleString()}${STAR_NAME}` },
      { href: donationsHref(true), label: "후원 내역", icon: Gift },
      { href: `/creator/${me.id}`, label: "내 제작자 페이지", icon: BookUser },
    ] : []),
  ];
  const help: MeLink[] = [
    { href: "/events", label: "이벤트", icon: PartyPopper },
    { href: "/notices", label: "공지사항", icon: Megaphone },
    { href: "/dev-notes", label: "개발자 노트", icon: NotebookText },
    { href: "/feedback", label: "피드백함", icon: MessageCircleMore },
    ...(support ? [{ href: `mailto:${support}`, label: "고객센터", icon: LifeBuoy, external: true, value: support }] : []),
    { href: DISCORD_INVITE, label: "아른 디스코드", icon: MessagesSquare, external: true },
    { href: "/policy", label: "약관 및 정책", icon: FileText },
    ...(me.role === "admin" ? [{ href: "/admin", label: "관리자", icon: Shield }] : []),
  ];

  return (
    <>
      <div className="grid gap-3 lg:grid-cols-2 lg:items-center lg:gap-8">
        <ProfileLine me={me} badge={badge ?? null} gradeLabel={gradeLabel} />
        <CrownCard points={me.points} expiringSoon={wallet.expiringSoon} reward={reward} />
      </div>

      <div className="mt-2 flex min-w-0 flex-col gap-[1.875rem] lg:mt-4 lg:gap-10">
        <ResumeRow title="하던 대화" items={resumes} />
        <CoverRow title="관심 캐릭터" href="/likes" items={liked} />
        <CoverRow title="첫 대화 추천" items={picks} />
        <div className="grid gap-[1.875rem] lg:grid-cols-3 lg:gap-12">
          {creator && <MenuGroup title="제작" links={making} />}
          <MenuGroup title="내 활동" links={reading} />
          {!creator && <MenuGroup title="제작" links={making} />}
          <MenuGroup title="안내" links={help}>
            <InstallRow />
          </MenuGroup>
        </div>
      </div>

      <div className="mt-6 flex flex-wrap items-center gap-2 border-t pt-4">
        <span className="mr-auto text-label text-subtle">아른 v{process.env.NEXT_PUBLIC_APP_VERSION ?? "1.0.0"}</span>
        {/* 넓은 화면은 머리줄에 테마 버튼이 있다 */}
        <div className="lg:hidden"><ThemeMenu label /></div>
        <LogoutButton />
      </div>
    </>
  );
}

function MeSkeleton() {
  return (
    <div aria-busy className="flex flex-col gap-3">
      <div className="grid gap-3 lg:grid-cols-2 lg:items-center lg:gap-8">
        <Skeleton className="h-14 w-full rounded-full" />
        <Skeleton className="h-[4.75rem] w-full rounded-card" />
      </div>
      <div className="mt-2 lg:mt-4"><RowSkeleton /></div>
    </div>
  );
}
