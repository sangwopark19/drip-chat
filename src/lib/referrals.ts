import "server-only";
import { and, count, eq, gt, gte, isNull, ne } from "drizzle-orm";
import { db } from "@/db";
import { referrals, user } from "@/db/schema";
import { FAN_REWARD_MONTHS, FAN_REWARD_RATE, POINT_NAME, REFERRAL_BONUS_DAYS, REFERRAL_MONTHLY_CAP, REFERRAL_REWARD, STAR_NAME } from "@/lib/config";
import { grantStars } from "@/lib/creator";
import { mailEnabled } from "@/lib/mail";
import { notify } from "@/lib/notifications";
import { grantPoints, type Executor } from "@/lib/points";

/*
 * 친구 초대 보상(2026-11 정책안 v2.8 E11): 초대 코드를 등록할 때가 아니라, 등록한 친구가 첫 실결제를 하면 양쪽에 준다.
 * 다계정 남용을 막으려고 추천한 사람은 최근 30일 REFERRAL_MONTHLY_CAP명까지만 받고, 메일 인증을 쓰는 환경에서는 인증 계정만 받는다.
 */

const DAY_MS = 86_400_000;

/** 웹과 스토어에서 첫 실결제 보상을 같은 지갑 트랜잭션 안에 한 번만 기록한다. */
export async function claimReferral(tx: Executor, refereeId: string, orderId: string, paidAt: Date) {
  const [claimed] = await tx
    .update(referrals)
    .set({ rewardedAt: paidAt })
    .where(and(eq(referrals.refereeId, refereeId), isNull(referrals.rewardedAt)))
    .returning({ referrerId: referrals.referrerId });
  if (!claimed) return null;
  // 같은 추천인의 동시 지급을 줄 세운다: 추천인 행을 먼저 잠근 뒤 30일 한도를 센다(잠그지 않으면 두 결제가 같은 수를 세어 한도를 넘는다).
  const [referrer] = await tx
    .select({ id: user.id, name: user.name, emailVerified: user.emailVerified, grade: user.creatorGrade })
    .from(user)
    .where(eq(user.id, claimed.referrerId))
    .for("update");
  const [referee] = await tx.select({ name: user.name }).from(user).where(eq(user.id, refereeId));
  // 추천인이 제작자면 이 첫 결제부터 팬 유입 보상 기간을 연다(rewardFanOnPayment).
  if (referrer && referrer.grade !== "none") {
    const until = new Date(paidAt);
    until.setMonth(until.getMonth() + FAN_REWARD_MONTHS);
    await tx.update(referrals).set({ fanUntil: until }).where(eq(referrals.refereeId, refereeId));
  }
  const [{ value: recent }] = await tx
    .select({ value: count() })
    .from(referrals)
    .where(
      and(
        eq(referrals.referrerId, claimed.referrerId),
        ne(referrals.refereeId, refereeId),
        gte(referrals.rewardedAt, new Date(+paidAt - 30 * DAY_MS)),
      ),
    );
  const referrerUnverified = Boolean(referrer) && mailEnabled() && !referrer!.emailVerified;
  const overCap = recent >= REFERRAL_MONTHLY_CAP;
  const referrerRewarded = Boolean(referrer) && !referrerUnverified && !overCap;
  // 이 결제를 전액 환불하면 남은 보상을 회수한다(lib/refund-entitlements.ts revokeOrderRewards).
  const opts = { kind: "bonus" as const, expiresInDays: REFERRAL_BONUS_DAYS, rewardOrderId: orderId };
  await grantPoints(refereeId, REFERRAL_REWARD, "referral", `${referrer?.name ?? "친구"}님의 초대로 첫 결제`, opts, tx);
  if (referrerRewarded) await grantPoints(referrer!.id, REFERRAL_REWARD, "referral", `${referee?.name ?? "친구"}님 초대 성공`, opts, tx);
  return { referrer, refereeName: referee?.name ?? "친구", referrerRewarded, referrerUnverified };
}

/**
 * 결제 지급(lib/payments.ts fulfillOrder) 뒤 부른다. 아직 보상하지 않은 초대가 있으면 보상 시각을 먼저 잡아 한 번만 준다.
 * 지급과 시각 기록을 한 트랜잭션으로 묶어, 지급이 실패하면 다음 결제 때 다시 시도한다.
 */
export async function rewardReferralOnPayment(refereeId: string, orderId: string) {
  const result = await db.transaction(tx => claimReferral(tx,refereeId,orderId,new Date()));
  if (!result) return;
  const reward = `${REFERRAL_REWARD.toLocaleString()}${POINT_NAME}`;
  await notify(refereeId, {
    type: "reward",
    title: `친구 초대 보상 ${reward}을 받았어요`,
    body: `${result.referrer?.name ?? "친구"}님의 초대로 첫 결제를 해 보너스를 드려요.`,
    href: "/store?tab=rewards",
  });
  if (!result.referrer) return;
  await notify(
    result.referrer.id,
    result.referrerRewarded
      ? { type: "reward", title: `친구 초대 보상 ${reward}을 받았어요`, body: `${result.refereeName}님이 첫 결제를 했어요.`, href: "/store?tab=rewards" }
      : {
          type: "reward",
          title: "초대한 친구가 첫 결제를 했어요",
          body: result.referrerUnverified
            ? "이메일 인증을 마친 계정만 초대 보상을 받을 수 있어 이번에는 보상이 지급되지 않았어요."
            : `최근 30일 초대 보상은 ${REFERRAL_MONTHLY_CAP}명까지라 이번에는 보상이 지급되지 않았어요.`,
          href: "/store?tab=rewards",
        },
  );
}

/**
 * 팬 유입 보상: 결제한 사람을 초대한 제작자에게, 보상 기간(referrals.fan_until) 안이면 결제액의 5%를 스타로 준다.
 * 결제 지급 뒤 실결제마다 한 번 부른다(rewardReferralOnPayment 다음, 첫 결제도 포함). 받은 스타는 정산 명세의 '팬 유입'으로 보인다.
 */
export async function rewardFanOnPayment(refereeId: string, order: { id: string; amount: number }) {
  const [row] = await db
    .select({ referrerId: referrals.referrerId, refereeName: user.name })
    .from(referrals)
    .innerJoin(user, eq(user.id, referrals.refereeId))
    .where(and(eq(referrals.refereeId, refereeId), gt(referrals.fanUntil, new Date())));
  if (!row) return 0;
  const stars = Math.floor(order.amount * FAN_REWARD_RATE);
  if (stars <= 0) return 0;
  // 주문을 남겨 두고, 환불하면 환불 비율만큼 회수한다(lib/refund-entitlements.ts revokeOrderRewards).
  await grantStars(row.referrerId, stars, "fan", `${row.refereeName}님 결제 팬 유입 보상 (${order.id.slice(-6)})`, null, db, order.id);
  await notify(row.referrerId, {
    type: "reward",
    title: `팬 유입 보상 ${stars.toLocaleString()}${STAR_NAME}이 적립됐어요`,
    body: `내 링크로 가입한 ${row.refereeName}님이 결제했어요.`,
    href: "/me/earnings",
  });
  return stars;
}
