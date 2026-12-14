import "server-only";
import { and, eq, gt, isNull, lte, or, sql } from "drizzle-orm";
import { db } from "@/db";
import { couponRedemptions, coupons } from "@/db/schema";
import { grantPoints, type Executor } from "@/lib/points";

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
    .where(and(eq(couponRedemptions.userId, userId), isNull(couponRedemptions.usedAt), validAt(now)))
    .orderBy(couponRedemptions.createdAt)
    .limit(1);
  return row ? { ...row, bonusDays: row.bonusDays ?? CHARGE_GIFT_DEFAULT_DAYS } : null;
}

/** 기본 크라운에 붙는 선물. 상한이 없으면 기본 크라운만큼 */
export function chargeGiftAmount(gift: Pick<ChargeGift, "maxBonus">, baseAmount: number) {
  return Math.max(0, Math.min(baseAmount, gift.maxBonus ?? baseAmount));
}

/**
 * 결제 확정 트랜잭션 안에서 부른다. 쓸 수 있는 쿠폰이 있으면 조건부 UPDATE로 '씀'을 먼저 차지한 뒤 보너스를 넣는다.
 * validAt: 쿠폰 기간을 볼 때(보통 주문을 만든 때). 같은 계정의 결제 두 건이 동시에 확정돼도 UPDATE ... WHERE used_at IS NULL 이 한 건만 통과한다.
 * real이 아니면(테스트 결제) 기본 크라운처럼 개발용으로 넣는다.
 */
export async function applyChargeGift(
  tx: Executor,
  input: { userId: string; orderId: string; baseAmount: number; real: boolean; validAt?: Date },
): Promise<{ title: string; amount: number; bonusDays: number } | null> {
  const now = new Date();
  const gift = await pendingChargeGift(input.userId, input.validAt ?? now, tx);
  if (!gift) return null;
  const amount = chargeGiftAmount(gift, input.baseAmount);
  if (amount <= 0) return null;
  const [claimed] = await tx
    .update(couponRedemptions)
    .set({ usedAt: now, orderId: input.orderId, bonus: amount })
    .where(and(eq(couponRedemptions.code, gift.code), eq(couponRedemptions.userId, input.userId), isNull(couponRedemptions.usedAt)))
    .returning({ code: couponRedemptions.code });
  if (!claimed) return null;
  await grantPoints(
    input.userId,
    amount,
    "coupon",
    `${gift.title} (충전 2배)`,
    { kind: input.real ? "bonus" : "dev", expiresInDays: gift.bonusDays, rewardOrderId: input.orderId },
    tx,
  );
  return { title: gift.title, amount, bonusDays: gift.bonusDays };
}

/** 관리자 쿠폰 목록: 충전 2배 쿠폰의 쓴 수와 더 준 보너스 합계 */
export async function chargeGiftStats(codes: string[]) {
  if (codes.length === 0) return new Map<string, { used: number; bonus: number }>();
  const rows = await db
    .select({
      code: couponRedemptions.code,
      used: sql<number>`count(${couponRedemptions.usedAt})::int`,
      bonus: sql<number>`coalesce(sum(${couponRedemptions.bonus}), 0)::int`,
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
