import { Suspense } from "react";
import Link from "next/link";
import type { Metadata } from "next";
import { Award, Ban, Bell, BookUser, Coins, Crown, FileText, Gift, Heart, ImagePlus, LifeBuoy, Megaphone, MessageCircleMore, MessageSquareMore, MessagesSquare, PencilLine, Settings2, Shield, ShieldCheck, SlidersHorizontal, Sparkles, Star, UserCog, UserPlus, UserRound } from "lucide-react";
import { AvatarImg } from "@/components/common/avatar-img";
import { companyEmail } from "@/components/legal/company";
import { DISCORD_INVITE } from "@/lib/feedback/options";
import { LogoutButton } from "@/components/me/logout-button";
import { QuickLinks, type QuickLink } from "@/components/me/quick-links";
import { Section } from "@/components/me/section";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { findBadge } from "@/lib/badges";
import { POINT_NAME, STAR_NAME } from "@/lib/config";
import { gradeInfo } from "@/lib/creator";
import { tierInfo } from "@/lib/club-tiers";
import { getWallet } from "@/lib/points";
import { requireUser } from "@/lib/session";

export const metadata: Metadata = { title: "마이페이지" };

export default function MePage() {
  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-5 px-4 py-6 sm:px-6 sm:py-8">
      <h1 className="text-xl font-bold">마이페이지</h1>
      <Suspense fallback={<MeSkeleton />}>
        <MeContent />
      </Suspense>
    </div>
  );
}

async function MeContent() {
  const me = await requireUser("/me");
  const wallet = await getWallet(me.id);
  const badge = findBadge(me.representativeBadge);
  const grade = gradeInfo(me.creatorGrade);
  const support = process.env.NEXT_PUBLIC_SUPPORT_EMAIL || companyEmail();

  const activity: QuickLink[] = [
    { href: "/likes", label: "관심 캐릭터", hint: "좋아요한 캐릭터 모아 보기", icon: Heart },
    { href: "/following", label: "팔로잉 제작자 캐릭터", hint: "팔로우한 제작자의 새 캐릭터", icon: UserPlus },
    { href: "/my/characters", label: "캐릭터 관리", hint: "만든 캐릭터·임시 저장·통계", icon: Sparkles },
    { href: "/ai-image", label: "AI 이미지", hint: "그림체 고르고 장면 적어 만들기", icon: ImagePlus },
    { href: "/me/donations", label: "나의 후원", hint: "보낸 후원·받은 후원", icon: Gift },
    { href: "/me/earnings", label: "나의 수익", hint: `보유 ${me.stars.toLocaleString()}${STAR_NAME}`, icon: Star },
    { href: "/creator-club", label: "제작자 클럽", hint: `현재 등급 ${grade.label}`, icon: Crown },
    { href: "/badges", label: "활동 배지", hint: badge ? `대표 배지 ${badge.emoji} ${badge.name}` : "대표 배지를 골라 보세요", icon: Award },
  ];
  const preferences: QuickLink[] = [
    { href: "/settings/profile", label: "기본 프로필", hint: "닉네임·이미지·소개·상세정보", icon: PencilLine },
    { href: "/me/personas", label: "페르소나 관리", hint: "대화 속 나의 모습", icon: BookUser },
    { href: "/settings/content", label: "콘텐츠 기본 설정", hint: "좋아하는 관계 장르", icon: SlidersHorizontal },
    { href: "/settings/chat", label: "채팅방 기본 설정", hint: "답변 길이·언어·글자 크기", icon: MessageSquareMore },
    // 세이프티 필터는 성인 인증·성인작 보기 메뉴라 사이트가 성인 콘텐츠를 숨기는 중에는 뺀다
    ...(me.adultContentVisible
      ? [{ href: "/settings/safety", label: "세이프티 필터", hint: me.adultVerified ? "성인 인증 완료" : "성인 인증·성인작 탐색", icon: ShieldCheck }]
      : []),
    { href: "/settings/notifications", label: "알림 설정", icon: Bell },
    { href: "/settings/blocks", label: "차단 목록", icon: Ban },
    { href: "/settings/account", label: "계정 관리", hint: "비밀번호·로그아웃·탈퇴", icon: UserCog },
  ];
  const help: QuickLink[] = [
    { href: "/feedback", label: "피드백함", hint: "비공개 의견과 운영팀 답변", icon: MessageCircleMore },
    { href: DISCORD_INVITE, label: "아른 디스코드", hint: "제작자·이용자와 이야기 나누기", icon: MessagesSquare, external: true },
    { href: "/notices", label: "공지사항", icon: Megaphone },
    { href: "/notifications", label: "알림함", icon: Bell },
    { href: "/store?tab=rewards", label: "친구 초대·쿠폰", hint: "초대 코드와 쿠폰 등록", icon: Gift },
    { href: "/policy/terms", label: "약관 및 정책", icon: FileText },
    ...(support ? [{ href: `mailto:${support}`, label: "고객센터", hint: support, icon: LifeBuoy, external: true }] : []),
    ...(me.role === "admin" ? [{ href: "/admin", label: "관리자", hint: "운영 콘솔", icon: Shield }] : []),
  ];

  return (
    <>
      <section className="flex flex-col gap-4 rounded-2xl border border-border/70 bg-card p-5 sm:flex-row sm:items-center sm:p-6">
        <AvatarImg src={me.image} name={me.name} className="size-16" />
        <div className="flex min-w-0 flex-1 flex-col gap-1">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="truncate text-lg font-bold">{me.name}</span>
            {badge && (
              <span title={badge.name} className="text-base">
                {badge.emoji}
              </span>
            )}
            {me.creatorGrade !== "none" && <Badge variant="secondary">{grade.label} 제작자</Badge>}
          </div>
          <span className="truncate text-sm text-muted-foreground">{me.email}</span>
          {me.bio && <p className="line-clamp-2 text-sm text-foreground/80">{me.bio}</p>}
        </div>
        <div className="flex gap-2">
          <Link href={`/creator/${me.id}`} className="rounded-full border px-3 py-1.5 text-xs font-medium hover:bg-accent">
            <UserRound className="mr-1 inline size-3.5" />내 프로필
          </Link>
          <Link href="/settings" className="rounded-full border px-3 py-1.5 text-xs font-medium hover:bg-accent">
            <Settings2 className="mr-1 inline size-3.5" />설정
          </Link>
        </div>
      </section>

      <section className="grid grid-cols-2 gap-3">
        <Link href="/store" className="bg-brand relative overflow-hidden rounded-2xl p-4 text-white shadow-lg shadow-primary/15">
          <p className="flex items-center gap-1 text-xs text-white/80">
            <Coins className="size-3.5" /> 보유 {POINT_NAME}
          </p>
          <p className="mt-1 text-2xl font-extrabold tabular-nums">{me.points.toLocaleString()}</p>
          <p className="mt-1 text-[11px] text-white/75">
            충전 {wallet.paid.toLocaleString()} · 보너스 {wallet.bonus.toLocaleString()}
            {wallet.dev > 0 && ` · 개발용 ${wallet.dev.toLocaleString()}`}
            {wallet.expiringSoon > 0 && ` · 7일 내 만료 ${wallet.expiringSoon.toLocaleString()}`}
          </p>
        </Link>
        <Link href="/me/earnings" className="rounded-2xl border border-border/70 bg-card p-4 hover:border-primary/40">
          <p className="flex items-center gap-1 text-xs text-muted-foreground">
            <Star className="size-3.5 text-amber-400" /> 제작자 수익
          </p>
          <p className="mt-1 text-2xl font-extrabold tabular-nums">
            {me.stars.toLocaleString()}
            <span className="ml-1 text-sm font-medium text-muted-foreground">{STAR_NAME}</span>
          </p>
          <p className="mt-1 text-[11px] text-muted-foreground">플로린샵 교환·정산 신청</p>
        </Link>
        {/* 결제 등급은 본인에게만 보인다 (정책안 v2.8 원칙) */}
        <Link href="/me/club" className="col-span-2 flex items-center justify-between gap-3 rounded-2xl border border-amber-500/30 bg-amber-500/[0.06] p-4 hover:border-amber-400/60">
          <span className="flex flex-col gap-0.5">
            <span className="flex items-center gap-1 text-xs text-muted-foreground">
              <Crown className="size-3.5 text-amber-400" /> 아른 클럽
            </span>
            <span className="text-lg font-bold">{tierInfo(me.clubTier).label}</span>
          </span>
          <span className="text-xs text-muted-foreground">페이백·출석 가산·등급 혜택 보기</span>
        </Link>
      </section>

      <Section title="활동">
        <QuickLinks links={activity} />
      </Section>
      <Section title="맞춤 설정">
        <QuickLinks links={preferences} />
      </Section>
      <Section title="소통 및 안내">
        <QuickLinks links={help} />
      </Section>

      <div className="flex items-center justify-between px-1">
        <span className="text-xs text-muted-foreground">아른 v{process.env.NEXT_PUBLIC_APP_VERSION ?? "1.0.0"}</span>
        <LogoutButton />
      </div>
    </>
  );
}

function MeSkeleton() {
  return (
    <>
      <Skeleton className="h-28 w-full rounded-2xl" />
      <div className="grid grid-cols-2 gap-3">
        <Skeleton className="h-28 rounded-2xl" />
        <Skeleton className="h-28 rounded-2xl" />
      </div>
      <Skeleton className="h-64 w-full rounded-2xl" />
    </>
  );
}
