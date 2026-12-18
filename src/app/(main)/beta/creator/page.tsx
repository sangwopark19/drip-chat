import { Suspense, type ReactNode } from "react";
import Link from "next/link";
import { ArrowUpRight, ChevronRight, Crown, Gem, TrendingUp, type LucideIcon } from "lucide-react";
import { CARD } from "@/components/home/home-sections";
import { Button } from "@/components/ui/button";
import { hasBetaCreatorGrant } from "@/lib/beta-creator-crowns";
import { BETA_RECRUIT_APPLY_URL, BETA_RECRUIT_DEADLINE_LABEL, isBetaRecruitOpen } from "@/lib/beta-creator-recruit";
import { FOUNDING_BONUS_RATE } from "@/lib/creator-rates";
import { homeSerif } from "@/lib/fonts";
import { getCurrentUser } from "@/lib/session";
import { cn } from "@/lib/utils";
import { CreatorInvitation } from "./creator-invitation";

export const metadata = { title: "클로즈베타 제작자 지원금", robots: { index: false } };

/*
 * 클로즈베타 제작자 지원금 수령 페이지. 선정 메일·알림·상점 리워드 탭에서 들어온다.
 * 모집 상태 → 혜택(3만 크라운 → 배분율 +3%p → 유지 조건 없음·배지) → 수령 순서로 보여 준다.
 * 선정 여부는 회원 화면에 드러내지 않는다(lib/beta-creator-crowns.ts).
 */
export default function CreatorInvitationPage() {
  return (
    <div className={cn(homeSerif.variable, "mx-auto flex w-full max-w-xl flex-col gap-5 px-4 py-6 sm:px-6 sm:py-10")}>
      <h1 className="font-serif text-2xl font-bold tracking-tight lg:text-[30px]">클로즈베타 제작자 지원금</h1>
      <Suspense fallback={<p role="status" className="text-sm text-muted-foreground">수령 정보를 확인하고 있어요.</p>}>
        <Invitation />
      </Suspense>
    </div>
  );
}

async function Invitation() {
  const me = await getCurrentUser();
  const granted = me ? await hasBetaCreatorGrant(me.id) : false;
  // 로그인 확인(쿠키) 뒤라 요청 시각으로 판정한다.
  const open = isBetaRecruitOpen(new Date());
  return (
    <>
      {!granted && <RecruitStatus open={open} />}
      <Benefits />
      <CreatorInvitation accountEmail={me?.email ?? null} granted={granted} />
    </>
  );
}

/** 모집 상태: 마감 전에는 신청서 링크, 마감 뒤에는 한 줄 안내 */
function RecruitStatus({ open }: { open: boolean }) {
  if (!open) return <p className="text-[13px] leading-relaxed text-muted-foreground">1기 모집은 마감됐어요. 선정된 분만 받을 수 있어요.</p>;
  return (
    <div className={cn("flex items-center gap-3 rounded-2xl px-4 py-3", CARD)}>
      <span aria-hidden className="size-2 shrink-0 rounded-full bg-primary" />
      <p className="min-w-0 flex-1 text-sm font-semibold">
        1기 모집 중 <span className="font-normal text-muted-foreground">· {BETA_RECRUIT_DEADLINE_LABEL}까지</span>
      </p>
      <Button asChild variant="outline" size="sm" className="shrink-0 rounded-full">
        <a href={BETA_RECRUIT_APPLY_URL} target="_blank" rel="noopener noreferrer">
          신청서 쓰기 <ArrowUpRight aria-hidden />
        </a>
      </Button>
    </div>
  );
}

const bonus = `${Math.round(FOUNDING_BONUS_RATE * 100)}%p`;

/** 1기 혜택. 3만 크라운을 크게, 배분율 가산과 유지 조건은 그 아래 줄로 */
function Benefits() {
  return (
    <section aria-label="클로즈베타 제작자 혜택" className={cn("flex flex-col rounded-2xl p-5 sm:p-6", CARD)}>
      <div className="flex items-start gap-3.5 pb-5">
        <BenefitIcon icon={Crown} />
        <div className="flex min-w-0 flex-col gap-1">
          <p className="text-[13px] font-medium text-muted-foreground">개발용 크라운</p>
          <p className="font-serif text-[34px] font-bold leading-none tracking-tight tabular-nums lg:text-[40px]">
            30,000<span className="ml-1 font-sans text-base font-semibold">개</span>
          </p>
          <p className="mt-1 text-[13px] leading-relaxed text-muted-foreground">작품을 만들고 대화를 테스트할 때 쓸 수 있어요.</p>
        </div>
      </div>
      <BenefitRow icon={TrendingUp} title={`모든 작품 배분율 +${bonus}`}>
        일반·아른 온리 작품 모두, 서비스 운영 기간 동안 받아요.
      </BenefitRow>
      <BenefitRow icon={Gem} title="유지 조건 없음 · 베타 제작자 배지">
        작품 업데이트를 쉬어도 기존 작품과 앞으로 공개할 작품 모두 계속 받아요.
      </BenefitRow>
      <Link href="/creator-club" className="mt-1 flex items-center gap-0.5 self-start pt-3 text-xs text-muted-foreground hover:text-foreground">
        등급별 배분율 보기 <ChevronRight aria-hidden className="size-3.5" />
      </Link>
    </section>
  );
}

function BenefitIcon({ icon: Icon }: { icon: LucideIcon }) {
  return (
    <span className="flex size-9 shrink-0 items-center justify-center rounded-full bg-muted text-muted-foreground">
      <Icon aria-hidden className="size-4" />
    </span>
  );
}

function BenefitRow({ icon, title, children }: { icon: LucideIcon; title: string; children: ReactNode }) {
  return (
    <div className="flex items-start gap-3.5 border-t border-border/60 py-4">
      <BenefitIcon icon={icon} />
      <div className="flex min-w-0 flex-col gap-0.5">
        <p className="text-sm font-semibold">{title}</p>
        <p className="text-[13px] leading-relaxed text-muted-foreground">{children}</p>
      </div>
    </div>
  );
}
