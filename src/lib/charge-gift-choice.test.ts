import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { after, afterEach, before, beforeEach, describe, test } from "node:test";
import { and, eq, isNull } from "drizzle-orm";
import { migrate } from "drizzle-orm/pglite/migrator";
import { nanoid } from "nanoid";
import { closeDb, db, getDb } from "@/db";
import { autoRecharges, couponRedemptions, coupons, orders, pointLots, user, type Order } from "@/db/schema";
import { chargeGiftTaken, FIRST_CHARGE_GIFT, firstChargeGift, GIFT_KEPT, pendingChargeGift, usableChargeGift } from "./coupon-gifts";
import { selectPayment } from "./pay-routing";
import { completeFirstPayReturn, createOrder, fulfillOrder, GIFT_TAKEN, maybeAutoRecharge, recoverStaleFirstPayOrder } from "./payments";
import { revokeOrderRewards } from "./refund-entitlements";
import { setSetting } from "./settings";
import { confirmTossPayment, confirmTossReturn } from "./toss-approval";

/*
 * 충전 2배 혜택을 주문마다 고르는 규칙(lib/coupon-gifts.ts, orders.charge_gift).
 * 결제사 응답만 흉내 내고 주문·승인 선점·지급은 실제 코드로 돌린다. 실행: pnpm test
 */

delete process.env.DATABASE_URL;
process.env.PGLITE_DIR = "memory://";
const originalFetch = globalThis.fetch;
const APPROVAL = "https://pay.firstpay.co.kr/approval";
const MX = "choice-fixture";

before(async () => {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  await migrate(getDb() as any, { migrationsFolder: "./drizzle" });
});
beforeEach(() => {
  Object.assign(process.env, { FIRSTPAY_ENV: "product", FIRSTPAY_MX_ID: MX, FIRSTPAY_PASS_KEY: "fixture-only" });
  for (const key of ["TOSS_LOCAL_REVIEW_HASH", "TOSS_TEST_CLIENT_KEY", "TOSS_TEST_SECRET_KEY", "TOSS_CLIENT_KEY", "TOSS_SECRET_KEY", "VERCEL"]) delete process.env[key];
  globalThis.fetch = async () => { throw new Error("외부 통신 금지"); };
});
afterEach(() => { globalThis.fetch = originalFetch; });
after(() => closeDb());

async function buyer() {
  const id = `u_${nanoid(10)}`;
  const me = { id, email: `${id.toLowerCase()}@example.invalid`, role: "user", name: "회원", adultVerifiedAt: new Date() };
  await db.insert(user).values({ ...me, emailVerified: true });
  return me;
}

async function giveCoupon(userId: string, patch: Partial<typeof coupons.$inferInsert> = {}) {
  const code = `C${nanoid(8).toUpperCase().replace(/[^A-Z0-9]/g, "A")}`;
  await db.insert(coupons).values({ code, title: "크리스마스 선물", kind: "charge_double", reward: 0, maxBonus: 50_000, bonusExpiresDays: 30, ...patch });
  await db.insert(couponRedemptions).values({ code, userId });
  return code;
}

const order = (me: Awaited<ReturnType<typeof buyer>>, price: number, useGift: boolean) =>
  createOrder(me, "charge", `drip-${price}`, "firstpay", { useGift });
const read = async (id: string) => (await db.select().from(orders).where(eq(orders.id, id)))[0];
const redemption = async (code: string) => (await db.select().from(couponRedemptions).where(eq(couponRedemptions.code, code)))[0];

/** 주문 하나로 들어온 크라운 [기본, 상품 보너스, 2배 선물] */
async function granted(id: string) {
  const lots = await db.select().from(pointLots);
  const sum = (pick: (l: (typeof lots)[number]) => boolean) => lots.filter(pick).reduce((s, l) => s + l.amount, 0);
  return [sum(l => l.orderId === id && l.kind !== "bonus"), sum(l => l.orderId === id && l.kind === "bonus"), sum(l => l.rewardOrderId === id)];
}

/** 퍼스트페이 승인 서버. 승인을 요청받은 주문 번호를 순서대로 돌려준다. */
function firstPay(answer: "approve" | "decline" | "lost" = "approve") {
  const asked: string[] = [];
  globalThis.fetch = async (url, options) => {
    const body = JSON.parse(String(options?.body));
    if (String(url) !== APPROVAL) return Response.json({ code: "200", data: { replyCode: "0000" } });
    asked.push(body.mxIssueNo);
    if (answer === "lost") throw new DOMException("timeout", "TimeoutError");
    const saved = await read(body.mxIssueNo);
    return Response.json({ code: "200", data: answer === "approve"
      ? { replyCode: "0000", tid: `t_${saved.id}`, mxIssueNo: saved.id, amount: saved.amount }
      : { replyCode: "9999", replyMessage: "한도 초과" } });
  };
  return asked;
}
const back = (o: Order, code = "0000") => completeFirstPayReturn({
  mxId: MX, mxIssueNo: o.id, amount: String(o.amount), code, message: "", fdTid: `fd_${o.id}`, approvalUrl: APPROVAL,
});

describe("이번 결제에 쓰기 / 아껴두기", () => {
  test("먼저 아껴두고 나중 결제에 골라 쓴다. 고르지 않은 주문은 상품 보너스만 받는다", async () => {
    const me = await buyer();
    const code = await giveCoupon(me.id);
    firstPay();
    const kept = await order(me, 5000, false);
    assert.equal(kept.chargeGift, GIFT_KEPT);
    assert.ok((await back(kept)).ok);
    assert.deepEqual(await granted(kept.id), [5_000, 250, 0]);
    assert.equal((await redemption(code)).usedAt, null, "아껴둔 쿠폰은 그대로 남는다");

    const used = await order(me, 30000, true);
    assert.equal(used.chargeGift, code);
    assert.ok((await back(used)).ok);
    assert.deepEqual(await granted(used.id), [30_000, 0, 30_000]);
    assert.equal((await redemption(code)).orderId, used.id);
    await assert.rejects(order(me, 10000, true), /혜택/, "한 번 쓴 쿠폰은 다시 고를 수 없다");
    assert.equal((await order(me, 10000, false)).chargeGift, GIFT_KEPT);
  });

  test("결제를 취소하거나 카드사가 거절하면 쿠폰이 남아 다시 고를 수 있다", async () => {
    const me = await buyer();
    const code = await giveCoupon(me.id);
    const canceled = await order(me, 10000, true);
    assert.equal((await back(canceled, "9000")).ok, false);
    firstPay("decline");
    const declined = await order(me, 10000, true);
    assert.equal((await back(declined)).ok, false);
    assert.equal((await redemption(code)).usedAt, null);
    firstPay();
    const paid = await order(me, 10000, true);
    assert.ok((await back(paid)).ok);
    assert.deepEqual(await granted(paid.id), [10_000, 0, 10_000]);
  });

  test("같은 쿠폰을 고른 결제창 두 개가 함께 끝나면 한 건만 승인하고, 다른 한 건은 청구하기 전에 멈춘다", async () => {
    const me = await buyer();
    await giveCoupon(me.id);
    const pair = [await order(me, 10000, true), await order(me, 30000, true)];
    const asked = firstPay();
    const results = await Promise.all(pair.map((o) => back(o)));
    assert.equal(asked.length, 1, "승인 요청은 한 번");
    assert.deepEqual(results.map((r) => r.ok).sort(), [false, true]);
    const lost = pair[results.findIndex((r) => !r.ok)];
    assert.ok(!asked.includes(lost.id));
    assert.match((await read(lost.id)).failReason ?? "", new RegExp(GIFT_TAKEN));
    assert.deepEqual(await granted(lost.id), [0, 0, 0]);
    assert.equal((await granted(asked[0]))[2], (await read(asked[0])).amount);
  });

  test("승인 결과를 모르는 주문이 쿠폰을 잡고 있으면 새 주문은 미리 막고, 정리되면 다시 쓸 수 있다", async () => {
    const me = await buyer();
    const code = await giveCoupon(me.id);
    const waiting = await order(me, 10000, true);
    const opened = await order(me, 10000, true);
    await db.update(orders).set({ paymentKey: "fd_waiting" }).where(eq(orders.id, waiting.id));
    await assert.rejects(order(me, 5000, true), /앞선 결제/);
    assert.equal((await order(me, 5000, false)).chargeGift, GIFT_KEPT, "아껴두고 결제하는 길은 열려 있다");
    const asked = firstPay();
    assert.equal((await back(opened)).ok, false);
    assert.deepEqual(asked, []);
    // 승인을 맡은 요청이 멈춘 주문은 망취소로 정리되고 쿠폰은 쓰이지 않은 채 남는다.
    await db.update(orders).set({ updatedAt: new Date(0) }).where(eq(orders.id, waiting.id));
    assert.ok(await recoverStaleFirstPayOrder(await read(waiting.id)));
    assert.equal((await redemption(code)).usedAt, null);
    assert.equal(await chargeGiftTaken({ id: "", userId: me.id, chargeGift: code }), false);
    assert.ok((await back(await order(me, 10000, true))).ok);
  });

  test("같은 승인 결과가 두 번 와도 한 번만 승인하고 쿠폰을 쓴 결제로 남는다", async () => {
    const me = await buyer();
    await giveCoupon(me.id);
    const o = await order(me, 10000, true);
    const asked = firstPay();
    await Promise.all([back(o), back(o)]);
    assert.ok((await back(o)).ok);
    assert.equal(asked.length, 1);
    assert.deepEqual(await granted(o.id), [10_000, 0, 10_000]);
  });

  test("끝나기 전에 고른 주문은 끝난 뒤 승인돼도, 운영자가 멈춰도 확인 창에서 본 대로 받는다", async () => {
    const me = await buyer();
    const code = await giveCoupon(me.id, { endsAt: new Date(Date.now() + 60_000) });
    const o = await order(me, 10000, true);
    await db.update(coupons).set({ endsAt: new Date(Date.now() - 1), active: false }).where(eq(coupons.code, code));
    await assert.rejects(order(me, 10000, true), /혜택/, "끝난 뒤에는 새로 고를 수 없다");
    firstPay();
    assert.ok((await back(o)).ok);
    assert.deepEqual(await granted(o.id), [10_000, 0, 10_000]);
  });

  test("전액 환불하면 남은 선물을 거두고 쿠폰은 돌아오지 않는다. 아껴둔 결제의 환불은 쿠폰에 영향이 없다", async () => {
    const me = await buyer();
    const code = await giveCoupon(me.id);
    firstPay();
    const kept = await order(me, 5000, false);
    await back(kept);
    // 연결이 하나인 PGlite에서는 트랜잭션 안에서 db로 읽으면 멈추므로 주문을 먼저 읽는다.
    const keptOrder = await read(kept.id);
    await db.transaction((tx) => revokeOrderRewards(tx, keptOrder, 5_000));
    assert.equal((await pendingChargeGift(me.id))?.code, code);
    const used = await order(me, 10000, true);
    await back(used);
    const usedOrder = await read(used.id);
    await db.transaction((tx) => revokeOrderRewards(tx, usedOrder, 10_000));
    const [lot] = await db.select().from(pointLots).where(eq(pointLots.rewardOrderId, used.id));
    assert.equal(lot.remaining, 0);
    assert.equal(await pendingChargeGift(me.id), null);
  });

  test("자동 충전은 받아 둔 쿠폰을 쓰지 않는다", async () => {
    const me = await buyer();
    const code = await giveCoupon(me.id);
    const auto = await createOrder(me, "charge", "drip-10000", "firstpay", { auto: true });
    assert.equal(auto.chargeGift, GIFT_KEPT);
    await fulfillOrder(auto.id);
    assert.deepEqual(await granted(auto.id), [10_000, 600, 0]);
    // 빌키가 없으면 결제하지 않으므로 설정이 켜져 있어도 쿠폰은 그대로다.
    await db.insert(autoRecharges).values({ userId: me.id, enabled: true, threshold: 1_000_000, productId: "drip-1000" });
    await maybeAutoRecharge(me, 0);
    assert.equal((await redemption(code)).usedAt, null);
    await assert.rejects(createOrder(me, "charge", "drip-10000", "firstpay", { auto: true, useGift: true }), /혜택/);
  });

  test("토스 심사 결제도 고른 주문만 쓰고, 겹친 주문은 승인하지 않는다", async () => {
    const me = await buyer();
    const code = await giveCoupon(me.id);
    Object.assign(process.env, {
      TOSS_TEST_CLIENT_KEY: "test_ck_fixture", TOSS_TEST_SECRET_KEY: "test_sk_fixture",
      TOSS_LOCAL_REVIEW_HASH: createHash("sha256").update(me.id + ":" + me.email).digest("hex"),
    });
    const toss = (price: number, use: boolean) => createOrder(me, "charge", `drip-${price}`, "toss", { useGift: use });
    const kept = await toss(1000, false);
    const pair = [await toss(5000, true), await toss(5000, true)];
    const asked: string[] = [];
    globalThis.fetch = async (_url, options) => {
      const body = JSON.parse(String(options?.body));
      asked.push(body.orderId);
      return Response.json({ ...body, totalAmount: body.amount, balanceAmount: body.amount, status: "DONE", currency: "KRW", method: "카드" });
    };
    const confirm = (o: Order) => confirmTossPayment(me, { orderId: o.id, paymentKey: `pk_${o.id}`, amount: o.amount });
    await confirm(kept);
    assert.equal((await redemption(code)).usedAt, null);
    await confirm(pair[0]);
    await confirm(pair[1]);
    assert.deepEqual(asked, [kept.id, pair[0].id]);
    assert.deepEqual(await granted(pair[0].id), [5_000, 0, 5_000]);
    const stopped = await read(pair[1].id);
    assert.deepEqual([stopped.status, stopped.failReason], ["failed", GIFT_TAKEN]);
  });
});

describe("토스 간편결제(일반 회원 실결제)와 함께 쓸 때", () => {
  const TOSS = "https://api.tosspayments.com/v1/payments";
  beforeEach(() => { Object.assign(process.env, { TOSS_CLIENT_KEY: "live_ck_fixture", TOSS_SECRET_KEY: "live_sk_fixture" }); });

  const easy = (me: Awaited<ReturnType<typeof buyer>>, price: number, useGift: boolean) =>
    createOrder(me, "charge", `drip-${price}`, "firstpay", { useGift, pay: { gateway: "toss", method: "kakaopay" } });
  const tossBack = (o: Order) => confirmTossReturn({ orderId: o.id, paymentKey: `pk_${o.id}`, amount: o.amount });

  /** 두 결제사의 승인 서버. 승인을 요청받은 주문을 순서대로 돌려준다. */
  function gateways() {
    const asked: string[] = [];
    globalThis.fetch = async (url, options) => {
      const body = JSON.parse(String(options?.body));
      if (String(url) === TOSS + "/confirm") {
        asked.push(body.orderId);
        return Response.json({ ...body, totalAmount: body.amount, balanceAmount: body.amount, status: "DONE", currency: "KRW",
          method: "간편결제", easyPay: { provider: "카카오페이" } });
      }
      if (String(url) !== APPROVAL) throw new Error("예상하지 않은 요청 " + url);
      asked.push(body.mxIssueNo);
      const saved = await read(body.mxIssueNo);
      return Response.json({ code: "200", data: { replyCode: "0000", tid: `t_${saved.id}`, mxIssueNo: saved.id, amount: saved.amount } });
    };
    return asked;
  }

  test("아껴두면 쿠폰이 남고 상품 보너스가 붙으며, 쓰기를 고르면 선물만 붙는다", async () => {
    const me = await buyer();
    const code = await giveCoupon(me.id);
    gateways();
    const kept = await easy(me, 5000, false);
    assert.deepEqual([kept.provider, kept.method, kept.chargeGift], ["toss", "카카오페이", GIFT_KEPT]);
    await tossBack(kept);
    assert.deepEqual(await granted(kept.id), [5_000, 250, 0]);
    assert.equal((await redemption(code)).usedAt, null);

    const used = await easy(me, 10000, true);
    assert.equal(used.chargeGift, code);
    await tossBack(used);
    assert.deepEqual(await granted(used.id), [10_000, 0, 10_000]);
    assert.equal((await redemption(code)).orderId, used.id);
  });

  test("같은 쿠폰을 고른 KPN 카드와 토스 간편결제가 함께 끝나도 한 건만 승인하고, 멈춘 쪽은 이유를 남긴다", async () => {
    for (const tossFirst of [true, false]) {
      const me = await buyer();
      await giveCoupon(me.id);
      const [card, kakao] = [await order(me, 10000, true), await easy(me, 10000, true)];
      const asked = gateways();
      // 멈춘 토스 결제는 오류로 끝나지 않는다. 결과 화면은 주문에 적힌 이유를 읽는다.
      await Promise.all(tossFirst ? [tossBack(kakao), back(card)] : [back(card), tossBack(kakao)]);
      assert.equal(asked.length, 1, "승인 요청은 한 번");
      const lost = await read(asked[0] === card.id ? kakao.id : card.id);
      assert.equal(lost.status, "failed");
      assert.match(lost.failReason ?? "", new RegExp(GIFT_TAKEN));
      assert.deepEqual(await granted(lost.id), [0, 0, 0]);
      assert.deepEqual(await granted(asked[0]), [10_000, 0, 10_000]);
    }
  });

  test("간편결제가 확인 중이면 KPN 주문도 같은 쿠폰을 고르지 못하고, 거절로 끝나면 다시 쓸 수 있다", async () => {
    const me = await buyer();
    const code = await giveCoupon(me.id);
    const waiting = await easy(me, 10000, true);
    globalThis.fetch = async () => { throw new DOMException("timeout", "TimeoutError"); };
    await assert.rejects(tossBack(waiting), /확인하고 있어요/);
    await assert.rejects(order(me, 10000, true), /앞선 결제/);
    globalThis.fetch = async (_url, options) => options?.method === "POST"
      ? Promise.reject(new Error("다시 승인하면 안 된다"))
      : Response.json({ orderId: waiting.id, paymentKey: `pk_${waiting.id}`, totalAmount: waiting.amount, currency: "KRW", status: "ABORTED" });
    await tossBack(waiting);
    assert.equal((await read(waiting.id)).status, "failed");
    assert.equal((await redemption(code)).usedAt, null);
    assert.equal((await order(me, 10000, true)).chargeGift, code);
  });

  test("간편결제를 모두 끄면 토스 키가 있어도 KPN 카드만 남고 주문도 전과 같다", async () => {
    await setSetting("payRoutes", "");
    const me = await buyer();
    const code = await giveCoupon(me.id);
    assert.deepEqual(await selectPayment(me, "card", "charge", 10_000), { gateway: "firstpay", method: "card" });
    await assert.rejects(selectPayment(me, "kakaopay", "charge", 10_000), /이용할 수 없어요/);
    const kept = await order(me, 10000, false);
    assert.deepEqual([kept.provider, kept.method, kept.chargeGift], ["firstpay", null, GIFT_KEPT]);
    const used = await order(me, 10000, true);
    assert.deepEqual([used.provider, used.method, used.chargeGift], ["firstpay", null, code]);
  });

  test("하루 한도는 받는 크라운이 아니라 결제 금액으로 센다", async () => {
    const me = await buyer();
    await giveCoupon(me.id);
    gateways();
    await tossBack(await easy(me, 30000, true));
    await assert.rejects(easy(me, 30000, false), /5만 원 미만/);
    assert.equal((await easy(me, 10000, false)).status, "pending");
  });
});

describe("선택을 기록하지 않는 이전 코드와 함께 돌 때", () => {
  /** 이전 코드가 쿠폰을 쓰던 문장 그대로 */
  const oldClaim = (code: string, userId: string, orderId: string) => db.update(couponRedemptions)
    .set({ usedAt: new Date(), orderId, bonus: 10_000 })
    .where(and(eq(couponRedemptions.code, code), eq(couponRedemptions.userId, userId), isNull(couponRedemptions.usedAt)))
    .returning({ code: couponRedemptions.code });

  test("이전 코드가 '아껴두기' 주문을 확정해도 쿠폰을 쓰지 못하고, 고른 주문과 옛 주문에는 쓴다", async () => {
    for (const [choice, claims] of [["kept", 0], ["chosen", 1], ["old", 1]] as const) {
      const me = await buyer();
      const code = await giveCoupon(me.id);
      const o = await order(me, 10000, choice === "chosen");
      if (choice === "old") await db.update(orders).set({ chargeGift: null }).where(eq(orders.id, o.id));
      assert.equal((await oldClaim(code, me.id, o.id)).length, claims, choice);
      assert.equal(!!(await redemption(code)).usedAt, claims === 1, choice);
    }
  });

  test("이전 코드가 만든 주문은 이미 받은 쿠폰을 그때 방식대로 받고, 승인 중이면 새 주문이 같은 쿠폰을 고르지 못한다", async () => {
    const me = await buyer();
    await giveCoupon(me.id);
    const old = await order(me, 10000, false);
    await db.update(orders).set({ chargeGift: null, paymentKey: "fd_old" }).where(eq(orders.id, old.id));
    await assert.rejects(order(me, 5000, true), /앞선 결제/);
    await fulfillOrder(old.id);
    assert.deepEqual(await granted(old.id), [10_000, 0, 10_000]);
  });
});

describe("첫 충전 혜택", () => {
  beforeEach(async () => {
    await setSetting("firstChargeGiftEnabled", true);
    await setSetting("firstChargeGiftFrom", "");
  });
  after(async () => { await setSetting("firstChargeGiftEnabled", false); });

  test("꺼져 있거나 시작일 전이면 없다", async () => {
    const me = await buyer();
    await setSetting("firstChargeGiftFrom", "2027-01-04");
    assert.equal(await firstChargeGift(me.id, new Date("2027-01-03T23:59:59+09:00")), null);
    assert.equal((await firstChargeGift(me.id, new Date("2027-01-04T00:00:00+09:00")))?.code, FIRST_CHARGE_GIFT);
    await setSetting("firstChargeGiftEnabled", false);
    assert.equal(await firstChargeGift(me.id, new Date("2027-01-04T00:00:00+09:00")), null);
  });

  test("소액 상품의 첫 결제에만 붙고, 한 번 충전한 계정에는 다시 보이지 않는다", async () => {
    const me = await buyer();
    await assert.rejects(order(me, 10000, true), /혜택/, "정해진 상품이 아니면 쓸 수 없다");
    firstPay();
    const first = await order(me, 5000, true);
    assert.equal(first.chargeGift, FIRST_CHARGE_GIFT);
    assert.ok((await back(first)).ok);
    assert.deepEqual(await granted(first.id), [5_000, 0, 5_000]);
    assert.equal(await firstChargeGift(me.id), null);
    await db.update(orders).set({ status: "canceled", refundedAmount: 5_000 }).where(eq(orders.id, first.id));
    assert.equal(await firstChargeGift(me.id), null, "환불해도 다시 주지 않는다");
  });

  test("크리스마스 쿠폰을 쓴 계정은 받지 못하고, 쿠폰을 아껴 둔 계정에는 쿠폰만 보인다", async () => {
    const me = await buyer();
    const code = await giveCoupon(me.id);
    assert.equal((await usableChargeGift(me.id))?.code, code);
    firstPay();
    await back(await order(me, 1000, true));
    assert.equal(await usableChargeGift(me.id), null);
  });

  test("첫 결제 두 건이 겹치면 한 건만 승인하고, 자동 충전은 첫 충전으로 세지 않는다", async () => {
    const me = await buyer();
    await fulfillOrder((await createOrder(me, "charge", "drip-1000", "firstpay", { auto: true })).id);
    const pair = [await order(me, 1000, true), await order(me, 5000, true)];
    const asked = firstPay();
    const results = await Promise.all(pair.map((o) => back(o)));
    assert.equal(asked.length, 1);
    assert.equal(results.filter((r) => r.ok).length, 1);
    const sums = await Promise.all(pair.map((o) => granted(o.id)));
    assert.equal(sums.filter((s) => s[2] > 0).length, 1);
  });
});
