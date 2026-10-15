import { cookies } from "next/headers";
import { CalendarCheck, Disc3, Ticket, UserPlus } from "lucide-react";
import { EVENT_BONUS_DAYS, POINT_NAME, REFERRAL_BONUS_DAYS, REFERRAL_REWARD, ROULETTE_REWARDS } from "@/lib/config";
import { compactNumber } from "@/lib/format";
import { getCheckinStatus, getReferralInfo, getSpinStatus } from "@/lib/queries/wallet";
import { CheckinCard } from "./checkin-card";
import { CouponForm } from "./coupon-form";
import { ReferralCard } from "./referral-card";
import { REFERRAL_CODE_PATTERN, REFERRAL_COOKIE } from "./referral-cookie";
import { Roulette } from "./roulette";
import { StoreSection } from "./section";

export async function RewardsTab({ userId }: { userId: string }) {
  const [checkin, spin, referral, cookieStore] = await Promise.all([
    getCheckinStatus(userId),
    getSpinStatus(userId),
    getReferralInfo(userId),
    cookies(),
  ]);
  const invited = cookieStore.get(REFERRAL_COOKIE)?.value?.toUpperCase() ?? "";
  const pendingCode = REFERRAL_CODE_PATTERN.test(invited) && invited !== referral.code ? invited : "";

  return (
    <div className="flex flex-col gap-5">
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

      <StoreSection
        title={
          <>
            <Disc3 className="size-4 text-primary" />
            오늘의 룰렛
          </>
        }
        description={`하루 한 번 돌려서 최대 ${compactNumber(Math.max(...ROULETTE_REWARDS.map((r) => r.amount)))} ${POINT_NAME}까지 받을 수 있어요. 꽝은 없어요.`}
      >
        <Roulette spunToday={spin.spunToday} todayReward={spin.reward} />
        <p className="mt-3 text-center text-xs text-muted-foreground">
          룰렛 보상은 보너스 {POINT_NAME}으로, 받은 날부터 {EVENT_BONUS_DAYS}일 동안 쓸 수 있어요.
        </p>
      </StoreSection>

      <StoreSection
        title={
          <>
            <Ticket className="size-4 text-primary" />
            쿠폰 등록
          </>
        }
        description="이벤트로 받은 쿠폰 코드를 입력해 주세요. 쿠폰은 계정당 한 번만 쓸 수 있어요."
      >
        <CouponForm />
      </StoreSection>

      <StoreSection
        title={
          <>
            <UserPlus className="size-4 text-primary" />
            친구 초대
          </>
        }
        description={`친구가 내 초대 코드를 등록하면 나와 친구 모두 ${REFERRAL_REWARD.toLocaleString()}${POINT_NAME}을 받아요. (유효기간 ${REFERRAL_BONUS_DAYS}일)`}
      >
        <ReferralCard
          code={referral.code}
          invited={referral.invited}
          earned={referral.earned}
          referredBy={referral.referredBy?.name ?? null}
          canEnter={referral.canEnter}
          deadline={referral.deadline}
          pendingCode={pendingCode}
        />
      </StoreSection>
    </div>
  );
}
