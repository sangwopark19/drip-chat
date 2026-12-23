import "server-only";
import { and, eq, gt, isNotNull, isNull, lte, ne, or, sql } from "drizzle-orm";
import { christmasCoupon, GIFT_CODE } from "@/components/events/gift-offer";
import { chargeGiftAmount, giftFits, type ChargeProduct } from "@/lib/charge-quote";
import { FIRST_CHARGE_GIFT_DAYS, FIRST_CHARGE_GIFT_PRODUCTS } from "@/lib/config";
import { liveEvents } from "@/lib/event-catalog";
import { findEvent } from "@/lib/events";
import { db } from "@/db";
import { couponRedemptions, coupons, orders, pointLots, user, type Order } from "@/db/schema";
import { WEB_ORDER_PROVIDERS } from "@/lib/payment-types";
import { kstDay, type Executor } from "@/lib/points";
import { getSettings } from "@/lib/settings";

/*
 * 충전 2배 혜택. 두 가지가 같은 길을 쓴다.
 * - 충전 2배 쿠폰(coupons.kind = charge_double): 받기(lib/actions/rewards.ts)는 기록만 남기고 크라운을 주지 않는다.
 *   회원이 결제 확인 창에서 '이번 결제에 쓰기'를 고른 주문에만 한 번 쓴다. 기획: drip-chat-planning 30_planning/36_크리스마스_신년_캠페인 §5.2.
 * - 첫 충전 혜택(first-charge): 관리자 설정으로 켠다(기본 꺼짐). 직접 결제한 적이 없는 계정의 소액 상품에 쿠폰 없이 붙는다.
 *
 * 공통 규칙
 * - 고른 혜택은 주문에 적고(orders.charge_gift), 지급할 때 그 값만 따른다. 자동 충전은 고를 수 없으므로 쓰지 않는다.
 * - 결제가 확정될 때(lib/payments.ts fulfillOrder) 같은 트랜잭션에서 '씀'으로 바꾸고, 그 충전의 기본 크라운만큼(maxBonus까지)
 *   보너스를 더 준다. 이 충전에는 상품 보너스와 스텝업을 붙이지 않는다.
 * - 두 주문이 같은 혜택을 고르면 먼저 승인을 맡은 주문만 결제한다. 나머지는 청구하기 전에 멈춘다(chargeGiftTaken).
 * - 결제 1건 보너스 상한(BONUS_TOTAL_CAP 25%)의 예외다(2026-12-09 대표 확정).
 * - 보너스 묶음에 rewardOrderId를 남겨 그 결제를 모두 환불하면 남은 만큼 거둔다(lib/refund-entitlements.ts). 쓴 혜택은 돌아오지 않는다.
 */

export const COUPON_KINDS = ["grant", "charge_double"] as const;
export type CouponKind = (typeof COUPON_KINDS)[number];

/** 선물 크라운 유효기간을 쿠폰에 적지 않았을 때 */
export const CHARGE_GIFT_DEFAULT_DAYS = 30;

/** orders.charge_gift 값. 쿠폰 코드는 대문자라 겹치지 않는다. */
export const GIFT_KEPT = "none";
export const FIRST_CHARGE_GIFT = "first-charge";

export type ChargeGift = {
  code: string;
  title: string;
  /** 화면 모양: 크리스마스 쿠폰, 그 밖의 쿠폰, 첫 충전 혜택 */
  theme: "christmas" | "coupon" | "first";
  maxBonus: number | null;
  bonusDays: number;
  endsAt: Date | null;
  /** 이 혜택을 쓸 수 있는 상품. 비우면 모든 충전 상품 */
  products?: readonly string[];
};

const validAt = (now: Date) =>
  and(
    eq(coupons.kind, "charge_double"),
    eq(coupons.active, true),
    or(isNull(coupons.startsAt), lte(coupons.startsAt, now)),
    or(isNull(coupons.endsAt), gt(coupons.endsAt, now)),
  );

const couponColumns = {
  code: coupons.code, title: coupons.title, maxBonus: coupons.maxBonus, bonusDays: coupons.bonusExpiresDays, endsAt: coupons.endsAt,
};
type CouponRow = Omit<ChargeGift, "bonusDays" | "theme"> & { bonusDays: number | null };
const toGift = (row: CouponRow): ChargeGift => ({
  ...row, bonusDays: row.bonusDays ?? CHARGE_GIFT_DEFAULT_DAYS, theme: row.code === GIFT_CODE ? "christmas" : "coupon",
});

/** 이 계정이 받아 두고 아직 쓰지 않은, 지금 쓸 수 있는 충전 2배 쿠폰 */
export async function pendingChargeGift(userId: string, now = new Date(), executor: Executor = db, code?: string): Promise<ChargeGift | null> {
  const [row] = await executor
    .select(couponColumns)
    .from(couponRedemptions)
    .innerJoin(coupons, eq(coupons.code, couponRedemptions.code))
    .where(and(eq(couponRedemptions.userId, userId), isNull(couponRedemptions.usedAt), lte(couponRedemptions.createdAt, now), validAt(now),
      code ? eq(couponRedemptions.code, code) : undefined))
    .orderBy(couponRedemptions.createdAt, couponRedemptions.code)
    .limit(1);
  return row ? toGift(row) : null;
}

const FIRST_CHARGE: ChargeGift = {
  code: FIRST_CHARGE_GIFT, title: "첫 충전 혜택", theme: "first", maxBonus: null,
  bonusDays: FIRST_CHARGE_GIFT_DAYS, endsAt: null, products: FIRST_CHARGE_GIFT_PRODUCTS,
};

/** 직접 결제한 충전. 자동 충전은 혜택을 고를 수 없었으므로 첫 충전으로 세지 않는다. 환불했어도 결제한 적은 있다. */
const paidByHand = (userId: string) => and(eq(orders.userId, userId), eq(orders.kind, "charge"), eq(orders.auto, false), isNotNull(orders.paidAt));

/** 첫 충전 혜택. 관리자 설정이 켜져 있고 시작일이 지났고, 이 계정이 충전한 적이 없을 때만 있다. */
export async function firstChargeGift(userId: string, now = new Date()): Promise<ChargeGift | null> {
  const setting = await getSettings(["firstChargeGiftEnabled", "firstChargeGiftFrom"]);
  if (!setting.firstChargeGiftEnabled || kstDay(now) < setting.firstChargeGiftFrom) return null;
  const [paid] = await db.select({ id: orders.id }).from(orders).where(paidByHand(userId)).limit(1);
  return paid ? null : FIRST_CHARGE;
}

/** 이 계정이 다음 충전에 쓸 수 있는 혜택 하나. 받아 둔 쿠폰이 있으면 쿠폰만 보여 주어 혜택이 겹치지 않게 한다. */
export async function usableChargeGift(userId: string, now = new Date()) {
  return (await pendingChargeGift(userId, now)) ?? (await firstChargeGift(userId, now));
}

export { chargeGiftAmount, GIFT_CODE };

/** 공개 행사의 버튼과 DB가 동시에 열려 있는 쿠폰만 소개한다. 다른 비공개 코드는 열거하지 않는다. */
export async function publicChargeGift(now = new Date(), userId?: string): Promise<ChargeGift | null> {
  const event = findEvent("christmas-gift", now, await liveEvents());
  const action = event && christmasCoupon(event, now);
  if (!event || !action) return null;
  const [row] = await db
    .select(couponColumns)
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
  return toGift({ ...row, endsAt });
}

/** 이 계정이 받은 쿠폰의 상태. 받지 않았으면 null */
export async function couponHolding(userId: string, code: string) {
  const [row] = await db.select({ usedAt: couponRedemptions.usedAt }).from(couponRedemptions)
    .where(and(eq(couponRedemptions.userId, userId), eq(couponRedemptions.code, code)));
  return row ?? null;
}

/** 크리스마스 쿠폰 카드의 상태. guest: 비회원, verify: 이메일 인증 전, ready: 바로 받을 수 있음, held: 받아 둠, used: 이미 씀 */
export type ChristmasGift =
  | { status: "guest" | "verify" | "ready" | "held"; gift: ChargeGift }
  | { status: "used"; gift: null };

/** 이벤트 페이지와 상점 리워드 탭이 보여 줄 크리스마스 쿠폰. 읽기만 한다. 기간이 끝났거나 수량이 없으면 null */
export async function christmasGift(userId: string | null, needsVerify: boolean, now = new Date()): Promise<ChristmasGift | null> {
  const holding = userId && await couponHolding(userId, GIFT_CODE);
  if (holding && holding.usedAt) return { status: "used", gift: null };
  if (userId && holding) {
    const gift = await pendingChargeGift(userId, now, db, GIFT_CODE);
    return gift && { status: "held", gift };
  }
  const gift = await publicChargeGift(now, userId ?? undefined);
  return gift && { status: !userId ? "guest" : needsVerify ? "verify" : "ready", gift };
}

/**
 * 고른 혜택을 다른 결제가 먼저 썼거나, 승인 결과를 기다리는 다른 주문이 잡고 있는지. 참이면 결제사에 승인을 요청하지 않는다(청구 없음).
 * 승인 직전에는 사용자 행을 잠근 트랜잭션에서 부른다. 같은 계정의 승인 선점이 줄을 서므로 두 주문이 함께 통과하지 못한다.
 * 결제창만 열고 끝내지 않은 주문은 혜택을 잡지 않는다.
 */
export async function chargeGiftTaken(order: Pick<Order, "id" | "userId" | "chargeGift">, tx: Executor = db) {
  const { id, userId, chargeGift } = order;
  if (!userId || !chargeGift || chargeGift === GIFT_KEPT) return false;
  const waiting = sql`(${orders.status} = 'pending' and ${orders.paymentKey} is not null and ${orders.provider} in ${[...WEB_ORDER_PROVIDERS]})`;
  const other = sql`${orders.userId} = ${userId} and ${orders.id} <> ${id} and ${orders.kind} = 'charge'`;
  // 확정과 겹쳐도 '승인 중'과 '씀' 사이가 비지 않도록 한 문장으로 읽는다.
  const taken = chargeGift === FIRST_CHARGE_GIFT
    ? sql`exists (select 1 from ${orders} where ${other} and not ${orders.auto} and (${orders.paidAt} is not null or ${waiting}))`
    // 선택을 기록하지 않던 코드의 주문(null)도 쿠폰을 쓸 수 있으므로 함께 본다.
    : sql`(exists (select 1 from ${orders} where ${other} and ${waiting} and coalesce(${orders.chargeGift}, ${chargeGift}) = ${chargeGift})
        or not exists (select 1 from ${couponRedemptions} where ${couponRedemptions.userId} = ${userId}
          and ${couponRedemptions.code} = ${chargeGift} and ${couponRedemptions.usedAt} is null))`;
  const rows = await tx.select({ id: user.id }).from(user).where(and(eq(user.id, userId), taken));
  return rows.length > 0;
}

/**
 * 결제 확정 트랜잭션 안에서 부른다. 주문에 적힌 선택대로 조건부 UPDATE로 '씀'을 먼저 차지한다. 호출자가 같은 트랜잭션에서 기본 충전과 선물을 지급한다.
 * 같은 계정의 결제 두 건이 동시에 확정돼도 UPDATE ... WHERE used_at IS NULL 이 한 건만 통과한다.
 */
export async function claimChargeGift(
  tx: Executor,
  order: Pick<Order, "id" | "userId" | "chargeGift" | "createdAt">,
  product: ChargeProduct,
): Promise<{ title: string; amount: number; bonusDays: number } | null> {
  const { userId, chargeGift } = order;
  if (!userId || chargeGift === GIFT_KEPT) return null;
  let gift: ChargeGift | null;
  if (chargeGift === null) {
    // 선택을 기록하지 않던 코드의 주문: 주문한 때 쓸 수 있던 쿠폰을 그때 방식대로 붙인다.
    gift = await pendingChargeGift(userId, order.createdAt, tx);
  } else if (chargeGift === FIRST_CHARGE_GIFT) {
    // 처음 충전인지는 주문을 만들 때와 승인 직전에 확인했다. 그 사이 다른 충전이 먼저 끝났어도 이 주문의 약속은 지키고, 두 번 주는 것만 막는다.
    await tx.select({ id: user.id }).from(user).where(eq(user.id, userId)).for("update");
    const [used] = await tx.select({ id: orders.id }).from(orders)
      .where(and(paidByHand(userId), ne(orders.id, order.id), eq(orders.chargeGift, FIRST_CHARGE_GIFT))).limit(1);
    gift = used ? null : FIRST_CHARGE;
  } else {
    // 주문을 만들 때 기간과 자격을 확인했다. 그 뒤 기간이 끝나거나 운영자가 멈춰도 확인 창에서 본 대로 지급한다.
    const [row] = await tx.select(couponColumns).from(coupons).where(eq(coupons.code, chargeGift));
    gift = row ? toGift(row) : null;
  }
  if (!gift || !giftFits(gift, product.id)) return null;
  const amount = chargeGiftAmount(gift, product.amount);
  if (amount <= 0) return null;
  if (gift.code !== FIRST_CHARGE_GIFT) {
    const [claimed] = await tx
      .update(couponRedemptions)
      .set({ usedAt: new Date(), orderId: order.id, bonus: amount })
      .where(and(eq(couponRedemptions.code, gift.code), eq(couponRedemptions.userId, userId), isNull(couponRedemptions.usedAt)))
      .returning({ code: couponRedemptions.code });
    if (!claimed) return null;
  }
  return { title: gift.title, amount, bonusDays: gift.bonusDays };
}

/** 결제 완료 화면: 이 결제에 붙은 2배 혜택과, 아껴 둔 쿠폰 */
export async function orderGift(order: Pick<Order, "id" | "userId" | "kind" | "status" | "auto">, now = new Date()) {
  if (!order.userId || order.kind !== "charge" || order.status !== "paid") return null;
  const [applied] = await db.select({ amount: pointLots.amount, expiresAt: pointLots.expiresAt }).from(pointLots)
    .where(and(eq(pointLots.userId, order.userId), eq(pointLots.rewardOrderId, order.id), eq(pointLots.source, "coupon"))).limit(1);
  const [coupon] = applied ? await db.select({ code: coupons.code, title: coupons.title }).from(couponRedemptions)
    .innerJoin(coupons, eq(coupons.code, couponRedemptions.code))
    .where(and(eq(couponRedemptions.userId, order.userId), eq(couponRedemptions.orderId, order.id))) : [];
  if (applied) return {
    state: "applied" as const, amount: applied.amount, expiresAt: applied.expiresAt,
    title: coupon?.title ?? FIRST_CHARGE.title, theme: !coupon ? "first" as const : coupon.code === GIFT_CODE ? "christmas" as const : "coupon" as const,
  };
  const kept = order.auto ? null : await pendingChargeGift(order.userId, now);
  return kept && { state: "held" as const, gift: kept };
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
