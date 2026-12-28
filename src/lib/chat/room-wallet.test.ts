import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import { registerHooks } from "node:module";
import { after, before, test } from "node:test";
import { pathToFileURL } from "node:url";
import { eq } from "drizzle-orm";
import { migrate } from "drizzle-orm/pglite/migrator";
import {
  armCheckoutReading, READING_TTL, saveCheckoutReading, takeCheckoutReading,
} from "@/components/chat/checkout-reading";
import { POST as returnFromCard } from "@/app/api/payments/firstpay/return/route";
import { GIFT_CODE } from "@/components/events/gift-offer";
import { db, getDb, closeDb } from "@/db";
import {
  aiModels, characters, chatRooms, checkIns, couponRedemptions, coupons, orders, siteEvents, user, userBlocks, userPasses,
} from "@/db/schema";
import { chargeQuote, repliesLeft, replyCountLabel } from "@/lib/charge-quote";
import { CHARGE_PRODUCTS, FREE_DAILY_LIMIT } from "@/lib/config";
import { pendingChargeGift, publicChargeGift } from "@/lib/coupon-gifts";
import { eventToJson } from "@/lib/event-schema";
import { EVENTS } from "@/lib/events";
import { completeFirstPayReturn, createOrder, fulfillOrder, paymentProviderFor, storeChargeRevision } from "@/lib/payments";
import { getBalance, grantPoints, kstDay } from "@/lib/points";
import type { CurrentUser } from "@/lib/session";
import type { CheckoutRequest } from "./room-wallet";

let wallet: typeof import("./room-wallet");
const modelId = "standard-test";
const item = CHARGE_PRODUCTS[0];

before(async () => {
  delete process.env.DATABASE_URL;
  delete process.env.RESEND_API_KEY;
  Object.assign(process.env, {
    PGLITE_DIR: "memory://", BETTER_AUTH_URL: "http://localhost:3000", BETTER_AUTH_SECRET: randomUUID(), FIRSTPAY_ENV: "develop",
    FIRSTPAY_MX_ID: "room-test", FIRSTPAY_PASS_KEY: randomUUID(),
  });
  // 실제 DB와 권한 코드를 쓰되 요청 컨텍스트가 필요한 Next 모듈만 분리한다.
  const hooks = registerHooks({
    resolve(id, context, next) {
      if (id === "next/navigation" || id === "next/server") {
        return { shortCircuit: true, url: pathToFileURL(__filename).href };
      }
      return next(id, context);
    },
  });
  try { wallet = await import("./room-wallet"); } finally { hooks.deregister(); }
  await migrate(getDb() as Parameters<typeof migrate>[0], { migrationsFolder: "./drizzle" });
  await db.insert(aiModels).values({ id: modelId, name: "일반 모델", cost: 60 });
});
after(closeDb);

async function fixture() {
  const viewer = (id: string) => ({ id, name: "회원", email: id + "@example.invalid", emailVerified: true,
    role: "user", clubTier: "knight", suspendedUntil: null, adultContentVisible: true } as CurrentUser);
  const me = viewer(randomUUID());
  const maker = viewer(randomUUID());
  await db.insert(user).values([me, maker].map(({ id, name, email }) => ({ id, name, email })));
  const [work] = await db.insert(characters).values({
    creatorId: maker.id, name: "연습 작품", status: "published", visibility: "public", reviewStatus: "approved",
  }).returning();
  const [saved] = await db.insert(chatRooms).values({ userId: me.id, characterId: work.id }).returning();
  const room = await wallet.checkoutRoom(me, saved.id);
  assert.ok(room);
  const { info } = await wallet.roomOffer(me, room);
  const request: CheckoutRequest = { roomId: room.id, modelId, fixed: 60, spendable: 0,
    revision: info.revision, attempt: randomUUID(), agreed: true };
  return { me, maker, room, work, request };
}

test("기본 답변은 현재 잔액에 실제 지급액을 더해 내린다. 쿠폰·상품·스텝업은 중복하지 않는다", () => {
  const gift = { theme: "coupon" as const, maxBonus: 50_000, title: "선물", bonusDays: 30, endsAt: null };
  const regular = chargeQuote(item, null, 0);
  const doubled = chargeQuote(item, gift, 10);
  assert.deepEqual([0, 20].map(n => repliesLeft(n + regular.total, 60)), [16, 17]);
  assert.deepEqual([0, 20].map(n => repliesLeft(n + doubled.total, 60)), [33, 33]);
  assert.deepEqual(chargeQuote(CHARGE_PRODUCTS[1], null, 25), { present: 0, step: 1000, bonus: 1250, total: 6250 });
  assert.deepEqual(chargeQuote(CHARGE_PRODUCTS[1], { ...gift, maxBonus: 900 }, 25), { present: 900, step: 0, bonus: 900, total: 5900 });
  assert.deepEqual([0, 59, 60, 120, 179, 180].map(n => repliesLeft(n, 60)), [0, 0, 1, 2, 2, 3]);
  assert.equal(repliesLeft(100, 0), null);
  assert.equal(replyCountLabel(0, 0, 60, 0), "이용권 적용");
  assert.equal(replyCountLabel(0, 0, 0, FREE_DAILY_LIMIT + 1), "오늘 무료 0회");
});

test("일반 공개 행사·남은 수량·계정당 등록·유효기간과 인증 상태가 동시에 맞아야 쿠폰을 노출한다", async () => {
  const { me, room } = await fixture();
  const when = new Date("2026-12-21T15:00:00+09:00");
  const coupon = { code: GIFT_CODE, kind: "charge_double", title: "공개 행사", reward: 0, maxBonus: 50_000, maxRedemptions: 1 };
  await db.insert(coupons).values({ ...coupon, code: "PRIVATE_FIXTURE" });
  assert.equal(await publicChargeGift(when), null);
  await db.insert(coupons).values(coupon);
  assert.equal((await publicChargeGift(when, me.id))?.code, GIFT_CODE);
  assert.equal(await publicChargeGift(new Date("2027-01-04T00:00:00+09:00")), null);
  const event = EVENTS.find(e => e.slug === "christmas-gift")!;
  await db.insert(siteEvents).values({ slug: event.slug, data: eventToJson(event), hidden: true });
  assert.equal(await publicChargeGift(when, me.id), null);
  await db.delete(siteEvents);
  process.env.RESEND_API_KEY = "verification-required";
  try {
    const unverified = await wallet.roomOffer({ ...me, emailVerified: false }, room, when);
    assert.ok(unverified.info.needsVerify);
    assert.equal(unverified.info.eligible, null);
    assert.equal(unverified.info.verifyGift?.bonusDays, 30);
    assert.equal(unverified.giftCode, null);
    assert.equal(JSON.stringify(unverified.info).includes(GIFT_CODE), false);
    const verified = await wallet.roomOffer(me, room, when);
    assert.equal(verified.info.eligible?.bonusDays, 30);
    assert.equal(verified.info.verifyGift, null);
    const expired = await wallet.roomOffer({ ...me, emailVerified: false }, room, new Date("2027-01-04T00:00:00+09:00"));
    assert.equal(expired.info.verifyGift, null);
    assert.equal(expired.info.eligible, null);
  } finally { delete process.env.RESEND_API_KEY; }
  await db.insert(couponRedemptions).values({ userId: me.id, code: GIFT_CODE, createdAt: when });
  assert.equal(await publicChargeGift(when, me.id), null);
  await db.update(coupons).set({ redeemedCount: 1 });
  assert.equal(await publicChargeGift(when), null);
  const applied = await wallet.roomOffer(me, room, when);
  assert.ok(applied.info.gift);
  assert.equal(applied.info.verifyGift, null);
  assert.equal(applied.info.eligible, null);
  await db.update(couponRedemptions).set({ usedAt: when });
  await db.update(coupons).set({ maxRedemptions: null });
  const spent = await wallet.roomOffer(me, room, when);
  assert.equal(spent.info.gift, null);
  assert.equal(spent.info.verifyGift, null);
  assert.equal(spent.info.eligible, null);
  await db.delete(couponRedemptions);
  await db.insert(couponRedemptions).values({ userId: me.id, code: "PRIVATE_FIXTURE", createdAt: when });
  const prior = await wallet.roomOffer(me, room, when);
  assert.equal(prior.giftCode, "PRIVATE_FIXTURE");
  assert.equal(prior.info.eligible, null);
  assert.equal(JSON.stringify(prior.info).includes("PRIVATE_FIXTURE"), false);
});

test("방 전용 잔액은 만료·다른 작품용 크레딧·보너스 전용 여부를 적용하고 출석 상태와 이용권을 다시 읽는다", async () => {
  const { me, room, request } = await fixture();
  const id = me.id;
  await grantPoints(id, 90, "charge");
  await grantPoints(id, 20, "signup");
  await grantPoints(id, 50, "event", "", { expiresAt: new Date(Date.now() - 10_000) });
  await grantPoints(id, 5000, "event", "", { kind: "dev", eventSource: "event_reward:sample:choice" });
  assert.equal((await wallet.roomBalance(id, room.characterId, true)).spendable, 20);
  assert.equal((await wallet.roomBalance(id, room.characterId, false)).spendable, 110);
  await db.insert(checkIns).values({ userId: id, day: kstDay(), reward: 20 });
  assert.equal((await wallet.roomOffer(me, room)).info.checked, true);
  await assert.rejects(wallet.validateRoomOrder(me, request, "charge", item.id), /잔액/);
  const expiresAt = new Date(Date.now() + 60_000);
  await db.insert(userPasses).values({ userId: id, productId: "pass", kind: "unlimited", expiresAt });
  await assert.rejects(wallet.validateRoomOrder(me, { ...request, spendable: 110 }, "charge", item.id), /잔액/);
  assert.equal((await wallet.roomBalance(id, room.characterId, false, expiresAt)).passes.length, 0);
});

test("충전을 먼저 보여 줄 회원은 실제로 결제하고 남은 금액이 있는 회원뿐이다", async () => {
  const { me, room } = await fixture();
  const paid = async () => (await wallet.roomBalance(me.id, room.characterId, false)).paidBefore;
  const order = (patch: Partial<typeof orders.$inferInsert>) => db.insert(orders).values({
    id: randomUUID(), userId: me.id, kind: "charge", productId: item.id, orderName: "충전", amount: 1000, provider: "firstpay", status: "paid", paidAt: new Date(), ...patch,
  });
  assert.equal(await paid(), false);
  await order({ provider: "firstpay_test" });
  await order({ provider: "mock" });
  await order({ status: "canceled", paidAt: null });
  await order({ refundedAmount: 1000 });
  assert.equal(await paid(), false, "시험 결제·취소·전액 환불은 세지 않는다");
  await order({ kind: "pass", refundedAmount: 300 });
  assert.equal(await paid(), true);
});

test("다른 계정·비상업·차단·성인·제재·검수·방 삭제에서는 주문이나 복귀 정보를 노출하지 않는다", async () => {
  const { me, maker, room, work, request } = await fixture();
  assert.equal(await wallet.checkoutRoom(me, "//outside.invalid"), null);
  assert.equal(await wallet.checkoutRoom(maker, room.id), null);
  assert.equal(wallet.checkoutSchema.safeParse({ ...request, agreed: false }).success, false);
  await assert.rejects(wallet.validateRoomOrder(maker, request, "charge", item.id));
  await assert.rejects(wallet.validateRoomOrder(me, request, "pass", "pass"));
  const approved = await wallet.validateRoomOrder(me, request, "charge", item.id);
  const pending = await createOrder(me, "charge", item.id, "firstpay", { room: approved });
  const order = { ...pending, status: "paid" };
  assert.equal(await wallet.roomReturnAction(me, pending), null);
  assert.equal(await wallet.roomReturnAction(maker, order), null);
  assert.equal(await wallet.roomReturnAction(me, { ...order, provider: "apple" }), null);
  assert.equal(await wallet.roomReturnAction({ ...me, suspendedUntil: new Date(Date.now() + 10000) }, order), null);
  await db.insert(userBlocks).values({ blockerId: maker.id, blockedId: me.id });
  assert.equal(await wallet.roomReturnAction(me, order), null);
  await db.delete(userBlocks);
  for (const patch of [{ visibility: "private" }, { reviewStatus: "pending" }, { isAdult: true }, { moderation: "violated" }]) {
    await db.update(characters).set({ visibility: "public", reviewStatus: "approved", isAdult: false, moderation: "normal", ...patch }).where(eq(characters.id, work.id));
    assert.equal(await wallet.roomReturnAction(me, order), null);
  }
  await db.update(characters).set({ moderation: "normal", nonCommercial: true }).where(eq(characters.id, work.id));
  const limited = await wallet.checkoutRoom(me, room.id);
  assert.ok(limited);
  assert.deepEqual((await wallet.roomOffer(me, limited)).info.products, []);
  await assert.rejects(wallet.validateRoomOrder(me, request, "charge", item.id), /충전/);
  await db.delete(chatRooms).where(eq(chatRooms.id, room.id));
  assert.equal(await wallet.roomReturnAction(me, order), null);
  const [stored] = await db.select().from(orders).where(eq(orders.id, order.id));
  assert.equal(stored.roomId, null);
});

test("같은 확인을 두 번 받아도 주문과 지급은 한 번이며 일반 상점 주문은 방과 연결하지 않는다", async () => {
  const { me, room, request } = await fixture();
  const draft = await wallet.validateRoomOrder(me, request, "charge", item.id);
  const order = await createOrder(me, "charge", item.id, "firstpay", { room: draft });
  await assert.rejects(createOrder(me, "charge", item.id, "firstpay", { room: draft }), /이미 접수/);
  const paid = await fulfillOrder(order.id, { method: "격리 검증" });
  assert.ok(paid);
  assert.equal(await fulfillOrder(order.id, {}), null);
  assert.equal(await getBalance(me.id), item.amount);
  const action = await wallet.roomReturnAction(me, paid);
  assert.equal(action?.href, `/chat/${room.id}`);
  assert.equal(action?.checkout.outcome, "success");
  assert.equal(action?.checkout.test, true);
  assert.ok(!JSON.stringify(action).includes(order.id));
  const ordinary = await createOrder(me, "charge", item.id, "firstpay");
  assert.equal(ordinary.roomId, null);
  assert.equal(await wallet.roomReturnAction(me, { ...ordinary, status: "paid" }), null);
});

test("결제창 취소와 거절 뒤에는 지급 없이 해당 방으로만 돌려보낸다", async () => {
  for (const code of ["9000", "9001"]) {
    const { me, room, request } = await fixture();
    const draft = await wallet.validateRoomOrder(me, request, "charge", item.id);
    const order = await createOrder(me, "charge", item.id, "firstpay", { room: draft });
    const result = await completeFirstPayReturn({
      mxIssueNo: order.id, code, mxId: "", amount: "", fdTid: "", approvalUrl: "", message: "",
    });
    assert.equal(result.ok, false);
    assert.equal(await getBalance(me.id), 0);
    const [failed] = await db.select().from(orders).where(eq(orders.id, order.id));
    const back = await wallet.roomReturnAction(me, failed);
    assert.equal(back?.href, `/chat/${room.id}`);
    assert.equal(back?.checkout.outcome, code === "9000" ? "cancel" : "fail");
  }
});

test("초안·위치는 탭 내 암호문으로만 남고 소유 계정·방·주문 일치 시 한 번만 복원된다", async () => {
  const { me, maker, room, request } = await fixture();
  const draft = await wallet.validateRoomOrder(me, request, "charge", item.id);
  const pending = await createOrder(me, "charge", item.id, "firstpay", { room: draft });
  const result = (await wallet.roomReturnAction(me, { ...pending, status: "failed" }))!.checkout;
  const secret = wallet.readingKey(me.id, room.id)!;
  const storage = new Map<string, string>();
  const store = {
    getItem: (k: string) => storage.get(k) ?? null,
    setItem: (k: string, v: string) => { storage.set(k, v); },
    removeItem: (k: string) => { storage.delete(k); },
  };
  const reading = { draft: "직접 쓰던 초안", top: 370, following: false, rejected: "전송하지 못한 글" };
  const save = () => saveCheckoutReading(secret, result.slot, reading, store, 100);
  await save();
  const data = [...storage.values()].join("");
  for (const text of [reading.draft, reading.rejected, me.id, room.id, pending.id, secret]) assert.ok(!data.includes(text));
  assert.equal(await takeCheckoutReading(secret, store, 200), null);
  armCheckoutReading({ ...result, slot: "other-order" }, store, 200);
  assert.equal(await takeCheckoutReading(secret, store, 200), null);
  armCheckoutReading(result, store, 200);
  const restored = await takeCheckoutReading(secret, store, 300);
  assert.deepEqual(restored?.reading, { ...reading, expires: READING_TTL + 100 });
  assert.equal(await takeCheckoutReading(secret, store, 300), null);
  for (const key of [wallet.readingKey(maker.id, room.id)!, wallet.readingKey(me.id, randomUUID())!]) {
    await save();
    armCheckoutReading(result, store, 200);
    assert.equal(await takeCheckoutReading(key, store, 300), null);
  }
  await save();
  armCheckoutReading(result, store, 200);
  assert.equal(await takeCheckoutReading(secret, store, READING_TTL + 100), null);
  assert.equal(storage.size, 0);
});

test("토스 심사 계정은 기존 상점에서만 테스트하고 대화 본문에서 SDK를 열거나 KPN으로 전환하지 않는다", async () => {
  const { me, room, request } = await fixture();
  const vercel = process.env.VERCEL;
  delete process.env.VERCEL;
  Object.assign(process.env, {
    TOSS_LOCAL_REVIEW_HASH: createHash("sha256").update(me.id + ":" + me.email).digest("hex"),
    TOSS_TEST_CLIENT_KEY: "test_ck_fixture", TOSS_TEST_SECRET_KEY: "test_sk_fixture",
  });
  try {
    assert.equal(paymentProviderFor(me), "toss");
    const { info } = await wallet.roomOffer(me, room);
    assert.equal(info.reviewStore, true);
    assert.equal(info.provider, "none");
    assert.deepEqual(info.products, []);
    assert.equal(info.checked, false);
    await assert.rejects(wallet.validateRoomOrder(me, request, "charge", item.id));
  } finally {
    if (vercel !== undefined) process.env.VERCEL = vercel;
    delete process.env.TOSS_LOCAL_REVIEW_HASH;
    delete process.env.TOSS_TEST_CLIENT_KEY;
    delete process.env.TOSS_TEST_SECRET_KEY;
  }
});

test("카드사 실패 폼의 원문과 임의 복귀 주소를 결과 URL에 복사하지 않는다", async () => {
  const { me, room, request } = await fixture();
  const draft = await wallet.validateRoomOrder(me, request, "charge", item.id);
  const pending = await createOrder(me, "charge", item.id, "firstpay", { room: draft });
  const res = await returnFromCard(new Request("https://example.invalid/api/payments/firstpay/return", {
    method: "POST",
    body: new URLSearchParams({
      code: "9000", message: "개인정보 예시", mxIssueNo: pending.id, returnTo: "https://outside.invalid",
      roomId: room.id, approvalUrl: "https://outside.invalid",
    }),
  }));
  assert.equal(res.status, 303);
  assert.equal(res.headers.get("location"), `https://example.invalid/store/payment/fail?orderId=${pending.id}&code=9000`);
});

test("동의 후 쿠폰이 등록되거나 해제되면 이전 예상액으로 주문을 만들지 않는다", async () => {
  const { me, room, request } = await fixture();
  await db.insert(coupons).values({ code: "GIFT_TEST", kind: "charge_double", title: "추가", reward: 0, maxBonus: 50_000 });
  await db.insert(couponRedemptions).values({ userId: me.id, code: "GIFT_TEST" });
  await assert.rejects(wallet.validateRoomOrder(me, request, "charge", item.id));
  const { info } = await wallet.roomOffer(me, room);
  assert.ok(info.gift);
  assert.ok(!JSON.stringify(info).includes("GIFT_TEST"));
  const fresh = { ...request, revision: info.revision };
  const draft = await wallet.validateRoomOrder(me, fresh, "charge", item.id, true);
  assert.equal(draft.giftCode, "GIFT_TEST");
  await db.update(coupons).set({ active: false }).where(eq(coupons.code, "GIFT_TEST"));
  await assert.rejects(createOrder(me, "charge", item.id, "firstpay", { room: draft }), /조건/);
});

test("대화방에서도 고른 주문에만 쿠폰을 쓰고, 아껴두면 상품 보너스를 주고 쿠폰은 남는다", async () => {
  const { me, room, request } = await fixture();
  await assert.rejects(wallet.validateRoomOrder(me, request, "charge", item.id, true), /조건/, "쓸 혜택이 없는데 쓰기를 고를 수 없다");
  await db.insert(coupons).values({ code: "ROOM_CHOICE", kind: "charge_double", title: "선물", reward: 0, maxBonus: 50_000 });
  await db.insert(couponRedemptions).values({ userId: me.id, code: "ROOM_CHOICE" });
  const ask = async (productId: string, use: boolean) => {
    const balance = await wallet.roomBalance(me.id, room.characterId, false);
    const { info } = await wallet.roomOffer(me, room);
    const draft = await wallet.validateRoomOrder(me, { ...request, attempt: randomUUID(), spendable: balance.spendable, revision: info.revision }, "charge", productId, use);
    return fulfillOrder((await createOrder(me, "charge", productId, "firstpay", { room: draft })).id);
  };
  const kept = await ask("drip-5000", false);
  assert.deepEqual([kept?.chargeGift, kept?.roomId, await getBalance(me.id)], ["none", room.id, 5_250]);
  assert.equal((await pendingChargeGift(me.id))?.code, "ROOM_CHOICE");
  const used = await ask("drip-10000", true);
  assert.deepEqual([used?.chargeGift, await getBalance(me.id)], ["ROOM_CHOICE", 25_250]);
  assert.equal(await pendingChargeGift(me.id), null);
});

test("상점 단건은 계정·상품·결제 환경·혜택이 바뀌면 이전 동의로 주문을 만들지 않는다", async () => {
  const { me, maker } = await fixture();
  const day = kstDay();
  const buy = (revision: string, useGift = false) => createOrder(me, "charge", item.id, "firstpay", { storeRevision: revision, useGift });
  const standard = storeChargeRevision(me.id, "firstpay", item, null, 0, day);
  for (const old of [
    storeChargeRevision(maker.id, "firstpay", item, null, 0, day),
    storeChargeRevision(me.id, "firstpay", CHARGE_PRODUCTS[1], null, 0, day),
    storeChargeRevision(me.id, "mock", item, null, 0, day),
    storeChargeRevision(me.id, "firstpay", item, null, 5, day),
    storeChargeRevision(me.id, "firstpay", item, null, 0, "2001-01-01"),
  ]) await assert.rejects(buy(old), /조건/);
  const code = "STORE_STALE";
  await db.insert(coupons).values({ code, kind: "charge_double", title: "선물", reward: 0 });
  await db.insert(couponRedemptions).values({ userId: me.id, code });
  await assert.rejects(buy(standard), /조건/);
  const gift = await pendingChargeGift(me.id);
  assert.ok(gift);
  const applied = storeChargeRevision(me.id, "firstpay", item, gift, 0, day);
  await db.update(coupons).set({ endsAt: new Date(0) }).where(eq(coupons.code, code));
  await assert.rejects(buy(applied), /조건/);
  await db.update(coupons).set({ endsAt: null }).where(eq(coupons.code, code));
  await db.update(couponRedemptions).set({ usedAt: new Date() }).where(eq(couponRedemptions.code, code));
  await assert.rejects(buy(applied), /조건/);
  assert.equal((await db.select().from(orders).where(eq(orders.userId, me.id))).length, 0);
  const order = await buy(standard);
  assert.equal(order.amount, item.price);
  assert.equal(order.roomId, null);
  assert.equal(order.status, "pending");
  await assert.rejects(buy(standard, true), /혜택/, "쓸 혜택이 없으면 쓰기로 주문할 수 없다");
  await db.update(couponRedemptions).set({ usedAt: null }).where(eq(couponRedemptions.code, code));
  const kept = await buy(applied);
  assert.equal(kept.chargeGift, "none");
  assert.doesNotMatch(kept.orderName, /선물/);
  const withGift = await buy(applied, true);
  assert.equal(withGift.chargeGift, code);
  assert.match(withGift.orderName, /선물/);
  assert.equal(withGift.amount, item.price);
  assert.equal(withGift.status, "pending");
});

test("대화방에서 연 상점은 같은 기본 차감·사용 가능 잔액으로 주문하며 조건 변경을 다시 검사한다", async () => {
  const { me, maker, room, work, request } = await fixture();
  const quote = () => wallet.storeRoomQuote(me, room.id, modelId);
  await grantPoints(me.id, 20, "signup");
  await grantPoints(me.id, 75, "event", "", { expiresAt: new Date(Date.now() - 1000) });
  const shown = await quote();
  assert.ok(shown);
  assert.equal(shown.cost.total, 60);
  assert.equal(shown.balance.spendable, 20);
  assert.equal(shown.model.id, modelId);
  assert.equal(shown.offer.revision, request.revision);
  assert.equal("giftCode" in shown, false);
  assert.equal("readingKey" in shown, false);
  assert.equal(await wallet.storeRoomQuote(maker, room.id, modelId), null);
  assert.equal(await wallet.storeRoomQuote(me, "https://other.invalid/", modelId), null);
  assert.equal(await wallet.storeRoomQuote(me, room.id, "unknown"), null);
  assert.equal(await wallet.storeRoomQuote(me, room.id, "x".repeat(257)), null);
  const input = { ...request, fixed: shown.cost.total, spendable: shown.balance.spendable, revision: shown.offer.revision };
  assert.equal((await wallet.validateRoomOrder(me, input, "charge", item.id)).roomId, room.id);
  await grantPoints(me.id, 5, "signup");
  await assert.rejects(wallet.validateRoomOrder(me, input, "charge", item.id), /잔액/);
  assert.equal((await quote())?.balance.spendable, 25);
  await db.update(characters).set({ nonCommercial: true }).where(eq(characters.id, work.id));
  assert.equal(await quote(), null);
  await db.update(characters).set({ nonCommercial: false, visibility: "private" }).where(eq(characters.id, work.id));
  assert.equal(await quote(), null);
  await db.update(characters).set({ visibility: "public" }).where(eq(characters.id, work.id));
  await db.insert(userPasses).values({
    userId: me.id, productId: "pass", kind: "unlimited", expiresAt: new Date(Date.now() + 86_400_000),
  });
  assert.equal(await quote(), null);
});

test("상점 견적과 주문은 기기에서 고른 답변 길이까지 넣은 1회 값으로 계산하고, 없으면 작품 권장값을 쓴다", async () => {
  const { me, room, work, request } = await fixture();
  const long = { outputMultiplier: 2 as const, thinkingEffort: "low" as const };
  // standard-test는 Gemini·GPT가 아니라 늘린 1배마다 25%가 붙는다.
  assert.equal((await wallet.storeRoomQuote(me, room.id, modelId))?.cost.total, 60);
  const shown = await wallet.storeRoomQuote(me, room.id, modelId, long);
  assert.equal(shown?.cost.total, 75);
  assert.equal(await wallet.storeRoomQuote(me, room.id, modelId, { outputMultiplier: 9 as never }), null);

  const input = { ...request, ...long, fixed: 75 };
  assert.equal((await wallet.validateRoomOrder(me, input, "charge", item.id)).roomId, room.id);
  await assert.rejects(wallet.validateRoomOrder(me, { ...input, fixed: 60 }, "charge", item.id), /조건이 바뀌었어요/);

  await db.update(characters).set({ chatSettings: { modelConfig: { mode: "bulk", outputLevel: 3, thinkingLevel: "low", models: [] } } })
    .where(eq(characters.id, work.id));
  assert.equal((await wallet.storeRoomQuote(me, room.id, modelId))?.cost.total, 90);
  assert.equal((await wallet.storeRoomQuote(me, room.id, modelId, { outputMultiplier: 1 }))?.cost.total, 60);
});
