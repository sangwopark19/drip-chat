import "server-only";
import { and, eq, gt, isNull, lte, or, sql } from "drizzle-orm";
import { christmasCoupon, GIFT_CODE } from "@/components/events/gift-offer";
import { chargeGiftAmount } from "@/lib/charge-quote";
import { liveEvents } from "@/lib/event-catalog";
import { findEvent } from "@/lib/events";
import { db } from "@/db";
import { couponRedemptions, coupons } from "@/db/schema";
import type { Executor } from "@/lib/points";

/*
 * 충전 2배 쿠폰(coupons.kind = charge_double). 기획: drip-chat-planning 30_planning/36_크리스마스_신년_캠페인 §5.2,
 * 크리스마스_이벤트_개발요청.md §3.
 *
 * - 등록(lib/actions/rewards.ts redeemCoupon)은 사용 기록만 남기고 크라운을 주지 않는다.
 * - 결제가 확정될 때(lib/payments.ts fulfillOrder) 쿠폰 기간 안이면 '등록하고 안 쓴' 기록을 같은 트랜잭션에서 '씀'으로 바꾸고,
 *   그 충전의 기본 크라운만큼(maxBonus까지) 보너스를 더 준다. 이 충전에는 상품 보너스와 스텝업을 붙이지 않는다.
 * - 결제 1건 보너스 상한(BONUS_TOTAL_CAP 25%)의 예외다(2026-12-09 대표 확정).
 * - 보너스 묶음에 rewardOrderId를 남겨 그 결제를 모두 환불하면 남은 만큼 거둔다(lib/refund-entitlements.ts).
 */

export const COUPON_KINDS = ["grant", "charge_double"] as const;
export type CouponKind = (typeof COUPON_KINDS)[number];

/** 선물 크라운 유효기간을 쿠폰에 적지 않았을 때 */
export const CHARGE_GIFT_DEFAULT_DAYS = 30;

export type ChargeGift = {
  code: string;
  title: string;
  maxBonus: number | null;
  bonusDays: number;
  endsAt: Date | null;
};

const validAt = (now: Date) =>
  and(
    eq(coupons.kind, "charge_double"),
    eq(coupons.active, true),
    or(isNull(coupons.startsAt), lte(coupons.startsAt, now)),
    or(isNull(coupons.endsAt), gt(coupons.endsAt, now)),
  );

/** 이 계정이 등록하고 아직 쓰지 않은, 지금 쓸 수 있는 충전 2배 쿠폰 */
export async function pendingChargeGift(userId: string, now = new Date(), executor: Executor = db): Promise<ChargeGift | null> {
  const [row] = await executor
    .select({ code: coupons.code, title: coupons.title, maxBonus: coupons.maxBonus, bonusDays: coupons.bonusExpiresDays, endsAt: coupons.endsAt })
    .from(couponRedemptions)
    .innerJoin(coupons, eq(coupons.code, couponRedemptions.code))
    .where(and(eq(couponRedemptions.userId, userId), isNull(couponRedemptions.usedAt), lte(couponRedemptions.createdAt, now), validAt(now)))
    .orderBy(couponRedemptions.createdAt, couponRedemptions.code)
    .limit(1);
  return row ? { ...row, bonusDays: row.bonusDays ?? CHARGE_GIFT_DEFAULT_DAYS } : null;
}

export { chargeGiftAmount };

/** 공개 행사의 버튼과 DB가 동시에 열려 있는 쿠폰만 소개한다. 다른 비공개 코드는 열거하지 않는다. */
export async function publicChargeGift(now = new Date(), userId?: string): Promise<ChargeGift | null> {
  const event = findEvent("christmas-gift", now, await liveEvents());
  const action = event && christmasCoupon(event, now);
  if (!event || !action) return null;
  const [row] = await db
    .select({ code: coupons.code, title: coupons.title, maxBonus: coupons.maxBonus, bonusDays: coupons.bonusExpiresDays, endsAt: coupons.endsAt })
    .from(coupons)
    .where(and(
      eq(coupons.code, GIFT_CODE),
      validAt(now),
      or(isNull(coupons.maxBonus), gt(coupons.maxBonus, 0)),
      or(isNull(coupons.maxRedemptions), sql`${coupons.redeemedCount} < ${coupons.maxRedemptions}`),
      userId ? sql`not exists (select 1 from ${couponRedemptions}
        where ${couponRedemptions.userId} = ${userId} and ${couponRedemptions.code} = ${coupons.code})` : undefined,
    ));
  if (!row) return null;
  // 행사·버튼은 종료 시각까지, 쿠폰은 그 시각 바로 전까지 유효하다.
  const endsAt = new Date(Math.min(event.endsAt.getTime() + 1, (action.until ?? event.endsAt).getTime() + 1,
    row.endsAt?.getTime() ?? Infinity));
  return { ...row, endsAt, bonusDays: row.bonusDays ?? CHARGE_GIFT_DEFAULT_DAYS };
}

/**
 * 결제 확정 트랜잭션 안에서 부른다. 쓸 수 있는 쿠폰이 있으면 조건부 UPDATE로 '씀'을 먼저 차지한다. 호출자가 같은 트랜잭션에서 기본 충전과 선물을 지급한다.
 * validAt: 쿠폰 기간을 볼 때(보통 주문을 만든 때). 같은 계정의 결제 두 건이 동시에 확정돼도 UPDATE ... WHERE used_at IS NULL 이 한 건만 통과한다.
 */
export async function claimChargeGift(
  tx: Executor,
  input: { userId: string; orderId: string; baseAmount: number; validAt: Date },
): Promise<{ title: string; amount: number; bonusDays: number } | null> {
  const now = new Date();
  const gift = await pendingChargeGift(input.userId, input.validAt, tx);
  if (!gift) return null;
  const amount = chargeGiftAmount(gift, input.baseAmount);
  if (amount <= 0) return null;
  const [claimed] = await tx
    .update(couponRedemptions)
    .set({ usedAt: now, orderId: input.orderId, bonus: amount })
    .where(and(eq(couponRedemptions.code, gift.code), eq(couponRedemptions.userId, input.userId), isNull(couponRedemptions.usedAt)))
    .returning({ code: couponRedemptions.code });
  if (!claimed) return null;
  return { title: gift.title, amount, bonusDays: gift.bonusDays };
}

/** 관리자 쿠폰 목록: 충전 2배 쿠폰의 쓴 수와 더 준 보너스 합계 */
export async function chargeGiftStats(codes: string[]) {
  if (codes.length === 0) return new Map<string, { used: number; bonus: number }>();
  const rows = await db
    .select({
      code: couponRedemptions.code,
      used: sql<number>`count(${couponRedemptions.usedAt})::int`,
      bonus: sql`coalesce(sum(${couponRedemptions.bonus}), 0)`.mapWith(Number),
    })
    .from(couponRedemptions)
    .where(sql`${couponRedemptions.code} in ${codes}`)
    .groupBy(couponRedemptions.code);
  return new Map(rows.map((r) => [r.code, { used: r.used, bonus: r.bonus }]));
}

/** 'M월 D일' (한국 시각). 끝나는 시각이 23:59:59면 그날로 읽힌다 */
export function kstMonthDay(d: Date) {
  return d.toLocaleDateString("ko-KR", { timeZone: "Asia/Seoul", month: "long", day: "numeric" });
}
