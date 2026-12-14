import { Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import {
  Ban,
  Bell,
  ChartNoAxesColumn,
  FileText,
  Mail,
  Megaphone,
  MessageSquareText,
  PencilLine,
  Scale,
  ShieldCheck,
  SlidersHorizontal,
  UserRound,
  UserRoundCog,
  UsersRound,
} from "lucide-react";
import { AvatarImg } from "@/components/common/avatar-img";
import { companyEmail } from "@/components/legal/company";
import { LogoutButton } from "@/components/me/logout-button";
import { SettingsGroup, SettingsLink } from "@/components/settings/settings-menu";
import { SETTINGS_CARD } from "@/components/settings/settings-shell";
import { Skeleton } from "@/components/ui/skeleton";
import { homeSerif } from "@/lib/fonts";
import { hasUnreadNotice } from "@/lib/notifications";
import { requireUser } from "@/lib/session";
import { cn } from "@/lib/utils";
import pkg from "../../../../package.json";

export const metadata: Metadata = { title: "설정" };

/*
 * 설정 메뉴. 마이페이지와 같은 결로 프로필 흰 카드 아래에 상자 없는 줄 목록을 묶음 제목으로 나눈다.
 * 넓은 화면(1024px 이상)에서는 묶음을 두 칸에 나눠 둔다(왼쪽 내 정보·맞춤 설정, 오른쪽 알림·개인정보·소통 및 안내).
 */
export default function SettingsHubPage() {
  return (
    <div className={cn(homeSerif.variable, "mx-auto flex w-full max-w-4xl flex-col gap-5 px-4 py-6 sm:px-6 sm:py-8 lg:gap-6")}>
      <h1 className="text-xl font-bold lg:text-2xl">설정</h1>
      <Suspense fallback={<HubSkeleton />}>
        <SettingsHub />
      </Suspense>
    </div>
  );
}

async function SettingsHub() {
  const me = await requireUser("/settings");
  const newNotice = await hasUnreadNotice(me.lastNoticeReadAt);
  const contactEmail = companyEmail();
  const safetyHint = !me.adultVerified
    ? me.adultVerifiedAt
      ? "성인 인증 기간이 끝났어요"
      : "성인 인증 전이에요"
    : me.showAdult
      ? "성인작 보기 켜짐"
      : "성인작 보기 꺼짐";

  return (
    <>
      <section className={cn("flex items-center gap-4 rounded-3xl p-4 sm:p-5", SETTINGS_CARD)}>
        <AvatarImg src={me.image} name={me.name} className="size-12 text-base lg:size-14 lg:text-lg" />
        <div className="flex min-w-0 flex-1 flex-col gap-0.5">
          <p className="truncate text-lg font-bold">{me.name}</p>
          <p className="truncate text-[13px] text-muted-foreground">{me.email}</p>
        </div>
        <Link
          href="/settings/profile"
          className="flex h-9 shrink-0 items-center justify-center gap-1.5 rounded-full border border-border/70 bg-card px-3.5 text-[13px] font-medium transition hover:bg-accent"
        >
          <PencilLine aria-hidden className="size-4" />
          프로필 수정
        </Link>
      </section>

      <div className="mt-3 grid gap-8 lg:mt-4 lg:grid-cols-2 lg:gap-x-12">
        <div className="flex min-w-0 flex-col gap-8">
          <SettingsGroup title="내 정보">
            <SettingsLink href="/settings/profile" icon={UserRound} label="기본 프로필" hint="닉네임·사진·생년월일·상세정보" />
            <SettingsLink href="/me/personas" icon={UsersRound} label="페르소나 관리" hint="대화 속 나의 여러 모습" />
          </SettingsGroup>

          <SettingsGroup title="맞춤 설정">
            <SettingsLink
              href="/settings/content"
              icon={SlidersHorizontal}
              label="콘텐츠 기본 설정"
              hint="먼저 추천받을 관계 장르(BL·HL·GL)"
            />
            <SettingsLink href="/settings/chat" icon={MessageSquareText} label="채팅방 기본 설정" hint="이 기기의 대화 기본값" />
            {/* 성인 인증·성인작 보기 메뉴: 사이트가 성인 콘텐츠를 숨기는 중에는 보이지 않는다 */}
            {me.adultContentVisible && <SettingsLink href="/settings/safety" icon={ShieldCheck} label="세이프티 필터" hint={safetyHint} />}
          </SettingsGroup>
        </div>

        <div className="flex min-w-0 flex-col gap-8">
          <SettingsGroup title="알림·개인정보">
            <SettingsLink href="/settings/notifications" icon={Bell} label="알림 설정" hint="받을 알림과 광고성 정보 수신" />
            <SettingsLink href="/settings/blocks" icon={Ban} label="차단 목록" hint="차단한 제작자·캐릭터·태그" />
            <SettingsLink href="/settings/analytics" icon={ChartNoAxesColumn} label="방문 분석" hint="화면 개선용 이용 기록 수집 켜기·끄기" />
            <SettingsLink
              href="/settings/account"
              icon={UserRoundCog}
              label="계정"
              hint={me.emailVerified ? "비밀번호·로그인 기기·회원 탈퇴" : "이메일 인증이 필요해요"}
              dot={!me.emailVerified}
            />
          </SettingsGroup>

          <SettingsGroup title="소통 및 안내">
            <SettingsLink href="/notices" icon={Megaphone} label="공지사항" dot={newNotice} />
            <SettingsLink href="/policy/terms" icon={FileText} label="이용약관" />
            <SettingsLink href="/policy/privacy" icon={Scale} label="개인정보처리방침" />
            <SettingsLink href="/policy" icon={FileText} label="운영 정책 전체" hint="커뮤니티·캐릭터 제작·청소년 보호 등" />
            {contactEmail && <SettingsLink href={`mailto:${contactEmail}`} icon={Mail} label="문의하기" hint={contactEmail} />}
          </SettingsGroup>
        </div>
      </div>

      {/* 마이페이지와 같은 맨 아래 줄: 버전과 로그아웃 */}
      <div className="mt-2 flex items-center justify-between border-t border-border/50 px-1 pt-5">
        <span className="text-xs text-muted-foreground">아른 v{pkg.version}</span>
        <LogoutButton />
      </div>
    </>
  );
}

function HubSkeleton() {
  return (
    <>
      <Skeleton className="h-20 w-full rounded-3xl sm:h-[88px]" />
      <div className="mt-3 grid gap-8 lg:mt-4 lg:grid-cols-2 lg:gap-x-12">
        <Skeleton className="h-72 w-full rounded-2xl" />
        <Skeleton className="h-72 w-full rounded-2xl" />
      </div>
    </>
  );
}
