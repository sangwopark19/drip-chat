import { Suspense } from "react";
import type { Metadata } from "next";
import { cookies } from "next/headers";
import { Award, Bell, Crown, FileText, Globe, Heart, ImagePlus, LifeBuoy, Megaphone, MessageCircleMore, MessagesSquare, MoonStar, Settings2, Shield, Sparkles, Ticket, UserPlus, Gift } from "lucide-react";
import { GuestGate } from "@/components/chats/guest-gate";
import { GuestTrial } from "@/components/chats/guest-trial";
import { ResumeRow } from "@/components/home/home-sections";
import { companyEmail } from "@/components/legal/company";
import { LogoutButton } from "@/components/me/logout-button";
import { CreatorTools, LikedCovers, MenuGroup, PersonaChips, ProfileCard, WalletRow, type MeLink } from "@/components/me/me-sections";
import { Skeleton } from "@/components/ui/skeleton";
import { InstallRow } from "@/components/web-app/install";
import { findBadge } from "@/lib/badges";
import { tierInfo } from "@/lib/club-tiers";
import { gradeInfo } from "@/lib/creator";
import { DISCORD_INVITE } from "@/lib/feedback/options";
import { GUEST_COOKIE, guestResume } from "@/lib/guest/store";
import { donationsHref, showsCreatorTools } from "@/lib/me-menu";
import { getWallet } from "@/lib/points";
import { listLikedCharacters } from "@/lib/queries/characters";
import { listPersonas } from "@/lib/queries/chats";
import { countMyWork } from "@/lib/queries/creator";
import { fortuneAccess } from "@/lib/fortune/access";
import { getSajuProfile } from "@/lib/fortune/profile";
import { recentResumes } from "@/lib/queries/home";
import { getCurrentUser, requireUser } from "@/lib/session";

export const metadata: Metadata = { title: "마이페이지" };

/*
 * 마이페이지. 하단 메뉴 '마이'로 들어오면 내 것(지갑·최근 대화·관심 캐릭터·페르소나)이 먼저 보이고, 메뉴는 아래 두 묶음에 둔다.
 * 제작자 묶음(제작 활동·제작자 수익)은 만든 캐릭터·임시 저장·등급·플로린 중 하나라도 있을 때만 보인다 (lib/me-menu.ts).
 * 기본 프로필·페르소나 관리·콘텐츠/채팅방/세이프티/알림 설정·차단·계정은 '설정'(/settings) 한 줄로 모은다.
 */
export default function MePage() {
  return (
    <div className="mx-auto flex w-full max-w-5xl flex-col gap-5 px-[var(--catalog-gutter)] py-6 sm:py-8 lg:gap-6">
      <h1 className="text-2xl font-bold tracking-tight lg:text-3xl">마이페이지</h1>
      <Suspense fallback={<MeSkeleton />}>
        <MeContent />
      </Suspense>
    </div>
  );
}

async function MeContent() {
  if (!(await getCurrentUser())) {
    const trial = await guestResume((await cookies()).get(GUEST_COOKIE)?.value);
    if (trial) return <GuestTrial trial={trial} />;
    // 탈퇴 대기 중인 계정은 틀의 WithdrawalGate가 대기 화면으로 보낸다.
    return <GuestGate reason="로그인하면 크라운과 관심 캐릭터를 여기서 볼 수 있어요." next="/me" />;
  }
  const me = await requireUser("/me");
  const [wallet, work, resumes, liked, personas, saju, fortune] = await Promise.all([
    getWallet(me.id),
    countMyWork(me.id),
    recentResumes(me, 4),
    listLikedCharacters(me, 12),
    listPersonas(me.id),
    getSajuProfile(me.id),
    fortuneAccess(),
  ]);
  const badge = findBadge(me.representativeBadge);
  const grade = gradeInfo(me.creatorGrade);
  const gradeLabel = grade.id === "none" ? null : grade.label;
  const creator = showsCreatorTools({ ...work, grade: me.creatorGrade, stars: me.stars });
  const support = process.env.NEXT_PUBLIC_SUPPORT_EMAIL || companyEmail();

  const activity: MeLink[] = [
    { href: "/likes", label: "관심 캐릭터", icon: Heart },
    { href: "/following", label: "팔로잉", icon: UserPlus },
    { href: "/ai-image", label: "AI 이미지", icon: ImagePlus },
    // 새해 운세 기간이거나 저장한 사주가 있을 때만 보인다
    ...(saju || fortune.usable ? [{ href: "/me/saju", label: "내 사주", icon: MoonStar }] : []),
    { href: "/badges", label: "활동 배지", icon: Award, value: badge?.emoji },
    // 제작자는 '제작 활동'에 후원 내역(받은 후원)이 있으므로 여기서는 비제작자(보낸 후원)에게만 둔다
    ...(creator ? [] : [{ href: donationsHref(false), label: "후원 내역", icon: Gift }]),
    { href: "/store?tab=rewards", label: "친구 초대·쿠폰", icon: Ticket },
  ];
  // 제작자의 나머지 도구는 위쪽 '제작 활동'에 있다
  const making: MeLink[] = [
    ...(creator ? [] : [
      { href: "/my/characters", label: "내 캐릭터", icon: Sparkles },
      { href: "/creator-club", label: "제작자 클럽", icon: Crown },
    ]),
    { href: "/my/worlds", label: "내 세계관", icon: Globe },
  ];
  const help: MeLink[] = [
    { href: "/notifications", label: "알림함", icon: Bell },
    { href: "/feedback", label: "피드백함", icon: MessageCircleMore },
    { href: DISCORD_INVITE, label: "아른 디스코드", icon: MessagesSquare, external: true },
    { href: "/notices", label: "공지사항", icon: Megaphone },
    ...(support ? [{ href: `mailto:${support}`, label: "고객센터", icon: LifeBuoy, external: true, value: support }] : []),
    { href: "/policy/terms", label: "약관 및 정책", icon: FileText },
    // 세이프티 필터 등 설정 항목은 /settings에 있다 (성인 콘텐츠 숨김 중 세이프티 필터를 빼는 조건도 그쪽에 있다)
    { href: "/settings", label: "설정", icon: Settings2 },
    ...(me.role === "admin" ? [{ href: "/admin", label: "관리자", icon: Shield }] : []),
  ];

  return (
    <>
      <ProfileCard me={me} badge={badge ?? null} gradeLabel={gradeLabel} />
      <WalletRow points={me.points} wallet={wallet} stars={me.stars} showStars={creator} tierLabel={tierInfo(me.clubTier).label} />
      {creator && <CreatorTools characters={work.characters} gradeLabel={gradeLabel} donationsHref={donationsHref(true)} />}

      <div className="mt-3 flex flex-col gap-10 lg:mt-4 lg:gap-12">
        <ResumeRow title="최근 대화" items={resumes} />
        {liked.length > 0 && <LikedCovers items={liked} />}
        <PersonaChips personas={personas} />
        <div className="grid gap-8 lg:grid-cols-2 lg:gap-12">
          <div className="flex min-w-0 flex-col gap-8">
            <MenuGroup title="활동" links={activity} />
            <MenuGroup title="제작" links={making} />
          </div>
          <MenuGroup title="안내 및 설정" links={help}>
            <InstallRow />
          </MenuGroup>
        </div>
      </div>

      <div className="mt-2 flex items-center justify-between border-t border-border/50 px-1 pt-5">
        <span className="text-xs text-muted-foreground">아른 v{process.env.NEXT_PUBLIC_APP_VERSION ?? "1.0.0"}</span>
        <LogoutButton />
      </div>
    </>
  );
}

function MeSkeleton() {
  return (
    <>
      <Skeleton className="h-32 w-full rounded-2xl sm:h-28" />
      <div className="grid gap-3 lg:grid-cols-[2fr_1fr]">
        <Skeleton className="h-32 rounded-2xl" />
        <Skeleton className="h-20 rounded-2xl lg:h-32" />
      </div>
      <Skeleton className="mt-3 h-24 w-full rounded-2xl" />
      <Skeleton className="h-64 w-full rounded-2xl" />
    </>
  );
}
