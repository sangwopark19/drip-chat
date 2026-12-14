import assert from "node:assert/strict";
import { after, before, describe, test } from "node:test";
import { and, eq } from "drizzle-orm";
import { migrate } from "drizzle-orm/pglite/migrator";
import { nanoid } from "nanoid";
import { closeDb, db, getDb } from "@/db";
import { couponRedemptions, coupons, notifications, orders, pointLots, pointTransactions, user } from "@/db/schema";
import { orderRefundDetails } from "@/lib/order-refunds";
import { getWallet, refundPoints, spendPoints } from "@/lib/points";
import { revokeOrderRewards } from "@/lib/refund-entitlements";
import { chargeGiftAmount, chargeGiftStats, pendingChargeGift } from "./coupon-gifts";
import { fulfillOrder } from "./payments";

/*
 * 충전 2배 쿠폰(lib/coupon-gifts.ts): 등록만으로는 주지 않고, 기간 안의 첫 충전에 기본 크라운만큼(상한까지) 보너스를 더 준다.
 * 메모리 PGlite에 실제 마이그레이션을 적용한다. 실행: pnpm test
 */

process.env.PGLITE_DIR = "memory://";
delete process.env.DATABASE_URL;

before(async () => {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  await migrate(getDb() as any, { migrationsFolder: "./drizzle" });
});
after(() => closeDb());

const KST = (s: string) => new Date(`${s}+09:00`);
const DAY = 86_400_000;

async function newUser() {
  const id = `u_${nanoid(10)}`;
  await db.insert(user).values({ id, name: `테스터${id.slice(-3)}`, email: `${id}@t.io`, emailVerified: true });
  return id;
}

/** 지금 쓸 수 있는 충전 2배 쿠폰. 기간을 넘기면 그 기간으로 만든다 */
async function newCoupon(opts: { startsAt?: Date; endsAt?: Date; maxBonus?: number | null; active?: boolean } = {}) {
  const code = `X${nanoid(8).toUpperCase().replace(/[^A-Z0-9]/g, "A")}`;
  await db.insert(coupons).values({
    code,
    title: "크리스마스 선물",
    kind: "charge_double",
    reward: 0,
    maxBonus: opts.maxBonus === undefined ? 50_000 : opts.maxBonus,
    bonusExpiresDays: 30,
    startsAt: opts.startsAt ?? new Date(Date.now() - DAY),
    endsAt: opts.endsAt ?? new Date(Date.now() + DAY),
    active: opts.active ?? true,
  });
  return code;
}

async function register(code: string, userId: string, createdAt?: Date) {
  await db.insert(couponRedemptions).values({ code, userId, createdAt });
  await db.update(coupons).set({ redeemedCount: 1 }).where(eq(coupons.code, code));
}

async function pendingCharge(userId: string, productId: string, amount: number, provider = "mock") {
  const id = `ord_${nanoid(24)}`;
  await db.insert(orders).values({ id, userId, kind: "charge", productId, orderName: "충전", amount, provider });
  return id;
}

/** 충전 2배 선물 묶음(rewardOrderId) */
const giftLots = async (userId: string) =>
  (await db.select().from(pointLots).where(eq(pointLots.userId, userId))).filter((l) => l.rewardOrderId);

/** 그 결제로 들어온 크라운: 기본(paid·dev), 상품 보너스·스텝업(orderId 보너스), 선물(rewardOrderId). 클럽 등급 보상 같은 다른 지급은 빼고 센다 */
async function byOrder(orderId: string) {
  const lots = await db.select().from(pointLots);
  const sum = (xs: typeof lots) => xs.reduce((s, l) => s + l.amount, 0);
  return {
    base: sum(lots.filter((l) => l.orderId === orderId && l.kind !== "bonus")),
    productBonus: sum(lots.filter((l) => l.orderId === orderId && l.kind === "bonus")),
    gift: sum(lots.filter((l) => l.rewardOrderId === orderId)),
    giftKind: lots.find((l) => l.rewardOrderId === orderId)?.kind,
  };
}

describe("충전 2배 쿠폰", () => {
  test("기간은 시작 시각부터 끝 시각 직전까지다", async () => {
    const id = await newUser();
    const code = await newCoupon({ startsAt: KST("2026-12-24T00:00:00"), endsAt: KST("2027-01-04T00:00:00") });
    await register(code, id, KST("2026-12-24T00:00:00"));
    assert.equal(await pendingChargeGift(id, KST("2026-12-23T23:59:59")), null);
    assert.equal((await pendingChargeGift(id, KST("2026-12-24T00:00:00")))?.code, code);
    assert.equal((await pendingChargeGift(id, KST("2027-01-03T23:59:59")))?.code, code);
    assert.equal(await pendingChargeGift(id, KST("2027-01-04T00:00:00")), null);
  });

  test("끈 쿠폰과 크라운 지급 쿠폰은 충전에 붙지 않는다", async () => {
    const id = await newUser();
    const off = await newCoupon({ active: false });
    await register(off, id);
    assert.equal(await pendingChargeGift(id), null);
    const grant = `G${nanoid(8).toUpperCase().replace(/[^A-Z0-9]/g, "A")}`;
    await db.insert(coupons).values({ code: grant, title: "지급", reward: 1000 });
    await db.insert(couponRedemptions).values({ code: grant, userId: id });
    assert.equal(await pendingChargeGift(id), null);
  });

  test("선물은 기본 크라운만큼이고 상한에서 자른다", () => {
    assert.equal(chargeGiftAmount({ maxBonus: 50_000 }, 30_000), 30_000);
    assert.equal(chargeGiftAmount({ maxBonus: 50_000 }, 100_000), 50_000);
    assert.equal(chargeGiftAmount({ maxBonus: null }, 100_000), 100_000);
  });

  test("등록만으로는 크라운이 들어오지 않는다", async () => {
    const id = await newUser();
    await register(await newCoupon(), id);
    const wallet = await getWallet(id);
    assert.equal(wallet.paid + wallet.bonus + wallet.dev, 0);
  });

  test("5만 원 충전이면 10만 크라운, 상품 보너스와 스텝업은 붙지 않고 다음 충전에는 선물이 없다", async () => {
    const id = await newUser();
    const code = await newCoupon();
    await register(code, id);

    const first = await pendingCharge(id, "drip-50000", 50_000);
    await fulfillOrder(first);
    assert.deepEqual(await byOrder(first), { base: 50_000, productBonus: 0, gift: 50_000, giftKind: "bonus" });
    const [lot] = await giftLots(id);
    assert.equal(lot.rewardOrderId, first);
    assert.equal(lot.orderId, null, "선물은 결제 묶음이 아니라 보상 묶음이다");
    assert.ok(lot.expiresAt && Math.abs(lot.expiresAt.getTime() - (Date.now() + 30 * DAY)) < 60_000, "30일 뒤 만료");
    const [order] = await db.select().from(orders).where(eq(orders.id, first));
    assert.equal(order.bonusAmount, 0, "25% 상한 계산용 상품·스텝업 보너스에는 선물을 넣지 않는다");
    const { rewards } = (await orderRefundDetails(first))!;
    assert.deepEqual([rewards.invite, rewards.gift, rewards.giftLeft], [0, 50_000, 50_000]);
    const [row] = await db.select().from(couponRedemptions).where(and(eq(couponRedemptions.code, code), eq(couponRedemptions.userId, id)));
    assert.deepEqual([row.orderId, row.bonus, Boolean(row.usedAt)], [first, 50_000, true]);
    const [tx] = await db
      .select()
      .from(pointTransactions)
      .where(and(eq(pointTransactions.userId, id), eq(pointTransactions.type, "coupon")));
    assert.equal(tx.description, "크리스마스 선물 (충전 2배)");
    const notes = await db.select().from(notifications).where(eq(notifications.userId, id));
    assert.ok(notes.some((n) => n.title === "크리스마스 선물 50,000크라운이 들어왔어요"));

    const second = await pendingCharge(id, "drip-10000", 10_000);
    await fulfillOrder(second);
    assert.deepEqual(await byOrder(second), { base: 10_000, productBonus: 600, gift: 0, giftKind: undefined }, "두 번째 충전에는 상품 보너스만 붙는다");
    assert.deepEqual(await chargeGiftStats([code]), new Map([[code, { used: 1, bonus: 50_000 }]]));
  });

  test("상한보다 큰 충전은 상한만큼만 더 준다", async () => {
    const id = await newUser();
    await register(await newCoupon({ maxBonus: 20_000 }), id);
    const order = await pendingCharge(id, "drip-30000", 30_000);
    await fulfillOrder(order);
    assert.deepEqual(await byOrder(order), { base: 30_000, productBonus: 0, gift: 20_000, giftKind: "bonus" });
  });

  test("등록 전에 시작한 주문은 선물을 쓰지 않고 다음 충전에 남긴다", async () => {
    const id = await newUser();
    const early = await pendingCharge(id, "drip-1000", 1_000);
    await db.update(orders).set({ createdAt: new Date(Date.now() - 60_000) }).where(eq(orders.id, early));
    const code = await newCoupon();
    await register(code, id);
    await fulfillOrder(early);
    assert.equal((await byOrder(early)).gift, 0);
    assert.equal((await pendingChargeGift(id))?.code, code);
  });

  test("두 결제가 함께 확정돼도 선물은 한 번만 붙는다", async () => {
    const id = await newUser();
    await register(await newCoupon(), id);
    const a = await pendingCharge(id, "drip-10000", 10_000);
    const b = await pendingCharge(id, "drip-10000", 10_000);
    await db.update(orders).set({ orderName: "크라운 10,000 (+선물 10,000)" }).where(eq(orders.userId, id));
    const results = await Promise.all([fulfillOrder(a), fulfillOrder(b)]);
    assert.equal(results.filter((r) => r?.orderName.includes("+선물")).length, 1);
    const notes = await db.select().from(notifications).where(and(eq(notifications.userId, id), eq(notifications.type, "system")));
    assert.equal(notes.filter((n) => n.body?.includes("+선물")).length, 1);
    const both = [await byOrder(a), await byOrder(b)];
    assert.equal(both.reduce((s, o) => s + o.gift, 0), 10_000, "선물은 한 건에만");
    assert.equal(both.reduce((s, o) => s + o.productBonus, 0), 600, "다른 한 건은 상품 보너스");
    assert.equal((await giftLots(id)).length, 1);
  });

  test("끝나기 전에 만든 주문은 끝난 뒤 확정돼도 선물을 받고, 시작 전에 만든 주문은 받지 않는다", async () => {
    const id = await newUser();
    await register(await newCoupon({ startsAt: new Date(Date.now() - 2 * DAY), endsAt: new Date(Date.now() - 60_000) }), id, new Date(Date.now() - DAY));
    const late = await pendingCharge(id, "drip-1000", 1_000);
    await db.update(orders).set({ createdAt: new Date(Date.now() - 120_000) }).where(eq(orders.id, late));
    await fulfillOrder(late);
    assert.equal((await byOrder(late)).gift, 1_000);

    const other = await newUser();
    await register(await newCoupon({ startsAt: new Date(Date.now() + 60_000) }), other);
    const early = await pendingCharge(other, "drip-1000", 1_000);
    await fulfillOrder(early);
    assert.equal((await byOrder(early)).gift, 0);
  });

  test("테스트 결제에는 개발용으로 넣어 보너스로 세지 않는다", async () => {
    const id = await newUser();
    await register(await newCoupon(), id);
    const order = await pendingCharge(id, "drip-5000", 5_000, "firstpay_test");
    await fulfillOrder(order);
    assert.deepEqual(await byOrder(order), { base: 5_000, productBonus: 0, gift: 5_000, giftKind: "dev" });
    assert.equal((await getWallet(id)).bonus, 0);
  });

  test("결제를 모두 환불하면 남은 선물을 거두고, 일부 환불이면 그대로 둔다", async () => {
    const id = await newUser();
    await register(await newCoupon(), id);
    const orderId = await pendingCharge(id, "drip-10000", 10_000);
    await fulfillOrder(orderId);
    await spendPoints(id, 3_000, "image", "사용");
    const before = await giftLots(id);
    const spentFromGift = 10_000 - before.reduce((s, l) => s + l.remaining, 0);
    const [order] = await db.select().from(orders).where(eq(orders.id, orderId));

    await db.transaction((tx) => revokeOrderRewards(tx, order, 5_000));
    assert.equal((await giftLots(id)).reduce((s, l) => s + l.remaining, 0), 10_000 - spentFromGift);

    await db.transaction((tx) => revokeOrderRewards(tx, order, 10_000));
    assert.equal((await giftLots(id)).reduce((s, l) => s + l.remaining, 0), 0);
    const [clawback] = await db
      .select()
      .from(pointTransactions)
      .where(and(eq(pointTransactions.userId, id), eq(pointTransactions.type, "order_refund")));
    assert.equal(clawback.amount, -(10_000 - spentFromGift));
    assert.match(clawback.description, /충전 2배/);
  });

  test("뒤늦은 사용 취소는 부분 환불 때만 선물을 복구한다", async () => {
    for (const full of [false, true]) {
      const id = await newUser();
      await register(await newCoupon(), id);
      const orderId = await pendingCharge(id, "drip-1000", 1_000);
      await fulfillOrder(orderId);
      const spent = await spendPoints(id, 300, "image", "생성");
      const refundedAmount = full ? 1_000 : 500;
      const [order] = await db.update(orders).set({ status: full ? "canceled" : "paid", refundedAmount }).where(eq(orders.id, orderId)).returning();
      await db.transaction((tx) => revokeOrderRewards(tx, order, refundedAmount));
      await refundPoints(id, spent, "생성 실패");
      assert.equal((await giftLots(id))[0].remaining, full ? 0 : 1_000);
    }
  });
});
