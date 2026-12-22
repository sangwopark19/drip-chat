import Link from "next/link";
import { and, eq } from "drizzle-orm";
import { cookies } from "next/headers";
import { CalendarCheck, ChevronRight, Crown, Disc3, MailCheck, Ticket, UserPlus } from "lucide-react";
import { authErrorMessage } from "@/components/auth/auth-error";
import { CARD } from "@/components/home/home-sections";
import { Button } from "@/components/ui/button";
import { db } from "@/db";
import { couponRedemptions } from "@/db/schema";
import { EVENT_BONUS_DAYS, POINT_NAME, REFERRAL_BONUS_DAYS, REFERRAL_REWARD } from "@/lib/config";
import { compactNumber } from "@/lib/format";
import { cn } from "@/lib/utils";
import { hasBetaCreatorGrant } from "@/lib/beta-creator-crowns";
import { pendingChargeGift } from "@/lib/coupon-gifts";
import { getCheckinStatus, getReferralInfo, getSpinStatus } from "@/lib/queries/wallet";
import { CheckinCard } from "./checkin-card";
import { ChargeGiftNotice } from "./charge-gift";
import { CouponForm } from "./coupon-form";
import type { CouponVerification } from "./coupon-link";
import { ReferralCard } from "./referral-card";
import { REFERRAL_CODE_PATTERN, REFERRAL_COOKIE } from "./referral-cookie";
import { Roulette } from "./roulette";
import { storeHref } from "./store-href";
import { StoreSection } from "./section";

/** 본인의 등록 내역만 확인한다. 미등록 코드의 유효 여부는 등록 시 서버에서 판정한다. */
async function registration(userId: string, code: string) {
  const [row] = await db.select({ usedAt: couponRedemptions.usedAt }).from(couponRedemptions)
    .where(and(eq(couponRedemptions.userId, userId), eq(couponRedemptions.code, code)));
  return row;
}

export async function RewardsTab({ userId, verifyEmail, coupon, verification, fromRoom }: {
  fromRoom: boolean;
  userId: string;
  verifyEmail?: string;
  coupon?: string;
  verification?: CouponVerification;
}) {
  const [checkin, spin, referral, cookieStore, betaGranted, gift, registered] = await Promise.all([
    getCheckinStatus(userId),
    getSpinStatus(userId),
    getReferralInfo(userId),
    cookies(),
    hasBetaCreatorGrant(userId),
    pendingChargeGift(userId),
    coupon ? registration(userId, coupon) : null,
  ]);
  const invited = cookieStore.get(REFERRAL_COOKIE)?.value?.toUpperCase() ?? "";
  const pendingCode = REFERRAL_CODE_PATTERN.test(invited) && invited !== referral.code ? invited : "";

  // 다른 창에서 먼저 등록한 뒤 돌아와도 입력칸에서 같은 코드를 다시 권하지 않는다.
  const initialCode = registered ? undefined : coupon;
  const instructions = verifyEmail
    ? "쿠폰을 등록하려면 먼저 이메일을 인증해 주세요."
    : initialCode
      ? "미리 입력된 코드를 확인하고 등록을 눌러 주세요."
      : "이벤트로 받은 쿠폰 코드를 입력해 주세요. 쿠폰은 계정당 한 번만 쓸 수 있어요.";
  const chargeHref = storeHref("charge", { fromRoom });
  const couponSection = (
    <StoreSection
      id="coupon"
      title={
        <>
          <Ticket className="size-4 text-primary" />
          쿠폰 등록
        </>
      }
      description={registered ? undefined : instructions}
    >
      {verification && !registered && (
        <p role="status" className="mb-3 text-sm font-medium">
          {verifyEmail ? authErrorMessage({ code: verification }) : "이메일 인증 완료"}
        </p>
      )}
      {registered && gift?.code !== coupon && (
        <p role="status" className="mb-3 text-sm">
          {registered.usedAt ? "이미 충전에 사용한 쿠폰이에요." : "이미 등록한 쿠폰이에요."}{" "}
          <Link href={storeHref("history", { fromRoom })} className="font-medium underline underline-offset-4">이용 내역 보기</Link>
        </p>
      )}
      {gift && <ChargeGiftNotice chargeHref={chargeHref} gift={gift} />}
      <CouponForm chargeHref={chargeHref} key={initialCode} initialCode={initialCode} verifyEmail={verifyEmail} />
    </StoreSection>
  );

  return (
    <div className="flex flex-col gap-5">
      {coupon && couponSection}
      {/* 클로즈베타 제작자 지원금 수령으로 가는 줄. 이미 받은 계정에는 보이지 않는다(선정 여부는 회원 화면에 드러내지 않는다). */}
      {!betaGranted && (
        <Link href="/beta/creator" className={cn("group flex items-center gap-3 rounded-2xl px-4 py-3.5 transition-shadow hover:shadow-md", CARD)}>
          <span className="flex size-9 shrink-0 items-center justify-center rounded-full bg-primary/10 text-primary">
            <Crown aria-hidden className="size-4" />
          </span>
          <span className="min-w-0 flex-1 text-sm font-semibold">클로즈베타 제작자 30,000크라운 받기</span>
          <ChevronRight aria-hidden className="size-4 shrink-0 text-muted-foreground group-hover:text-foreground" />
        </Link>
      )}
      {verifyEmail && (
        <div role="status" className="flex items-start gap-3 rounded-2xl border border-amber-500/30 bg-amber-500/10 p-4 sm:p-5">
          <MailCheck className="mt-0.5 size-4 shrink-0 text-amber-400" />
          <div className="flex min-w-0 flex-1 flex-col gap-1">
            <p className="text-sm font-semibold">이메일 인증을 마치면 보상을 받을 수 있어요</p>
            <p className="text-xs leading-relaxed text-muted-foreground">
              출석 체크·{spin.slots ? "룰렛·" : ""}쿠폰·친구 초대 보상은 이메일을 인증한 계정에만 드려요. 한 사람이 여러 계정으로
              보상을 받는 것을 막기 위해서예요.
            </p>
          </div>
          {!coupon && (
            <Button asChild size="sm" className="shrink-0 rounded-full">
              <Link href="/settings/account" target={fromRoom ? "_blank" : undefined} rel="noreferrer">인증하기{fromRoom && " (새 탭)"}</Link>
            </Button>
          )}
        </div>
      )}
      <StoreSection
        title={
          <>
            <CalendarCheck className="size-4 text-primary" />
            출석 체크
          </>
        }
        description={`매일 출석하고 보너스 ${POINT_NAME}을 받아요. 한국 시간 자정에 새로 시작해요.`}
      >
        <CheckinCard status={checkin} />
      </StoreSection>

      {/* 룰렛은 관리자 설정에서 켰을 때만 보인다. */}
      {spin.slots && (
        <StoreSection
          title={
            <>
              <Disc3 className="size-4 text-primary" />
              오늘의 룰렛
            </>
          }
          description={`하루 한 번 돌려서 최대 ${compactNumber(Math.max(...spin.slots.map((r) => r.amount)))} ${POINT_NAME}까지 받을 수 있어요. 꽝은 없어요.`}
        >
          <Roulette slots={spin.slots} spunToday={spin.spunToday} todayReward={spin.reward} />
          <p className="mt-3 text-center text-xs text-muted-foreground">
            룰렛 보상은 보너스 {POINT_NAME}으로, 받은 날부터 {EVENT_BONUS_DAYS}일 동안 쓸 수 있어요.
          </p>
        </StoreSection>
      )}

      {!coupon && couponSection}

      <StoreSection
        title={
          <>
            <UserPlus className="size-4 text-primary" />
            친구 초대
          </>
        }
        description={`친구가 내 초대 코드를 등록하고 첫 결제를 하면 나와 친구 모두 ${REFERRAL_REWARD.toLocaleString()}${POINT_NAME}을 받아요. (유효기간 ${REFERRAL_BONUS_DAYS}일)`}
      >
        <ReferralCard
          code={referral.code}
          invited={referral.invited}
          waiting={referral.waiting}
          earned={referral.earned}
          referredBy={referral.referredBy?.name ?? null}
          referredRewarded={referral.referredBy?.rewarded ?? false}
          canEnter={referral.canEnter}
          deadline={referral.deadline}
          pendingCode={pendingCode}
        />
      </StoreSection>
    </div>
  );
}
