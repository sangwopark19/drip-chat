import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { migrate } from "drizzle-orm/pglite/migrator";
import { eq } from "drizzle-orm";
import { db, closeDb, getDb } from "@/db";
import {
  adGuestTrials, aiUsage, analyticsEvents, analyticsSessions, characters, chatRooms,
  coupons, couponRedemptions, creatorEarnings, messages, orders, pointTransactions, pointLots, starTransactions, user,
} from "@/db/schema";
import { countSocialReturn } from "@/lib/analytics/callback-count";
import { readerFunnel } from "./reader-funnel";

delete process.env.DATABASE_URL;
process.env.PGLITE_DIR = "memory://";
process.env.ANALYTICS_INTERNAL_USER_IDS = "staff";
process.env.MOBILE_REVIEW_USER_IDS = '["tester"]';
before(() => migrate(getDb() as Parameters<typeof migrate>[0], { migrationsFolder: "./drizzle" }));
after(closeDb);

const start = new Date("2025-01-01T00:00:00+09:00");
const at = (hours: number) => new Date(+start + hours * 3_600_000);
const until = at(960);
const run = () => readerFunnel(start, until);

test("아직 관찰하지 못한 값은 집계가 비어도 전체 행과 함께 나온다", async () => {
  const data = await run();
  assert.equal(data.entries[0].browsers, 0);
  assert.equal(data.cohorts[0].members, 0);
  assert.equal(data.actions.firstText, null);
  assert.equal(data.sales.net, 0);
});

test("공유·광고 방문, 가입과 체험 이관, 정상 새 답변, 실제 첫 충전 및 성숙 분모를 분리한다", async () => {
  const accounts = {
    reader: 23, copied: 43, pending: 959, noSession: 951, admin: 2, tester: 4,
    staff: 16, demo: 25, maker: -25, returning: -50,
  };
  await db.insert(user).values(Object.entries(accounts).map(([id, h]) => ({
    id, name: id, role: id === "admin" ? "admin" : "user", createdAt: at(h),
    email: id + (id === "demo" ? "@review.areun.ai" : "@example.invalid"),
  })));
  const [work] = await db.insert(characters).values({ creatorId: "maker", name: "테스트작" }).returning();
  const [own] = await db.insert(characters).values({ creatorId: "copied", name: "테스트작" }).returning();
  const visit = (id: string, uid: string | null, time: number, extra: Partial<typeof analyticsSessions.$inferInsert> = {}) =>
    db.insert(analyticsSessions).values({
      id, userId: uid, visitorId: uid ?? "unknown", consent: true, startedAt: at(time), landingPath: "/",
      utmSource: "instagram", utmMedium: "paid_social", utmCampaign: "campaign", utmContent: "version_a",
      ...extra,
    });
  await visit("original", "reader", 16);
  await visit("staff", "staff", 15);
  await visit("tester", "tester", 3);
  await visit("owner", "admin", 1);
  await visit("anon", null, 1, { visitorId: "admin" });
  await visit("ignored", "noSession", 944, { consent: false });
  await visit("switch", "reader", 22, { utmContent: "version_b", device: "mobile", os: "iOS", browser: "iOS 인앱" });
  await visit("share", "copied", 42, { utmSource: "maker_abc1234567", utmMedium: "creator", utmCampaign: "scene_share", utmContent: "own-abcdef1234" });
  await visit("old", "pending", 920);
  await visit("later", "reader", 32, { utmContent: "later_ad" });
  const room = async (userId: string, created: number, characterId = work.id, guestTurns: number | null = 5) =>
    (await db.insert(chatRooms).values({ userId, characterId, guestTurns, createdAt: at(created) }).returning())[0].id;
  const target = await room("reader", 23.1);
  const copy = await room("copied", 44, work.id, 2);
  const ownRoom = await room("copied", 44, own.id, null);
  const existing = await room("returning", 6);
  const direct = await room("pending", 959.1, work.id, null);
  const other = await room("reader", 23.2, work.id, null);
  let count = 0;
  const message = (roomId: string, hour: number, role = "assistant", readerSubmit: boolean | null = true) =>
    db.insert(messages).values({ roomId, createdAt: at(hour), role, readerSubmit, content: "원문비공개", id: "m" + ++count });
  await message(target, 23.15, "user", null);
  await message(copy, 44.1, "user", null);
  await message(copy, 44.15, "assistant", null);
  await message(copy, 44.2, "assistant", false);
  await message(ownRoom, 44.3);
  await message(existing, 8);
  await message(direct, 959.4, "user");
  await message(direct, 959.5);
  await message(other, 23.25);
  await message(target, 23.3, "user");
  for (const t of [23.4, 23.5, 23.6, 23.7, 24, 100.12]) await message(target, t);
  const event = (sessionId: string, name: string, hour: number, path = "/", props = {}) =>
    db.insert(analyticsEvents).values({ sessionId, name, path, props, createdAt: at(hour), type: "event", id: "e" + ++count });
  await event("switch","reader_interaction",22.2);
  await event("switch","guest_input_visible",22.25,"/",{ ms: 872 });
  await event("switch","guest_choices_visible",22.26);
  await event("switch","guest_first_send",22.4, "/", { suggested: true });
  await event("switch","guest_reply_visible",22.5, "/", { turn: 1, ms: 800 });
  await event("switch","guest_join_error",23.01,"/chat/guest",{ reason: "code" });
  await event("switch","guest_join_code",23.05);
  await event("switch","room_offer_later",23.6,"/chat/" + target);
  await event("switch","room_defer_reason",23.61,"/chat/" + target,{reason:"method"});
  await event("switch","room_defer_reason",23.62,"/chat/" + target,{reason:"method"});
  await event("switch","room_defer_reason",23.63,"/chat/" + target,{reason:"price",test:true});
  await event("share","room_defer_reason",44.2,"/chat/" + target,{reason:"free"});
  await event("switch","room_coupon_visible",23.25,"/chat/" + target, { state: "verify" });
  await event("switch","room_coupon_verify",23.26,"/chat/" + target);
  await event("switch","room_coupon_error",23.28,"/chat/" + target, {test:true});
  await event("switch","store_coupon_visible",24,"/store",{state:"eligible"});
  await event("switch","store_coupon_attempt",24.1,"/store");
  await event("switch","store_coupon_registered",24.11,"/store");
  await event("switch","store_product_select",24.2,"/store");
  await event("share","store_product_select",44.1,"/store",{test:true});
  await event("share","store_product_select",44.12,"/other");
  await event("switch","room_offer_visible",23.3,"/chat/" + target);
  await event("switch","room_offer_visible",23.5,"/chat/" + target);
  await event("share","room_offer_visible",44.1,"/chat/" + copy, { test: true });
  await event("share","room_product_select",44.11,"/chat/" + copy, { test: true, amount: 1000 });
  await event("share","room_offer_visible",44.2,"/chat/" + target);
  await event("share","room_offer_visible",44.5,"/chat/" + ownRoom);
  await event("switch","room_product_select",23.7,"/chat/" + target,{ amount: 1000 });
  await event("later","room_checkout_return",100.05,"/chat/" + target,{ outcome: "success" });
  const order = (id: string, hour: number, patch: Partial<typeof orders.$inferInsert> = {}) =>
    db.insert(orders).values({
      id, userId: "reader", roomId: target, status: "paid", kind: "charge", productId: "small",
      createdAt: at(hour - 0.02), paidAt: at(hour), amount: 1000, provider: "firstpay", orderName: "테스트 상품", ...patch,
    });
  await order("auto", 30, { auto: true });
  await order("test", 40, { provider: "toss_test" });
  await order("pass", 40, { kind: "pass" });
  await order("full", 50, { refundedAmount: 1000 });
  await order("void", 60, { paidAt: null, status: "canceled" });
  await order("first", 100, { refundedAmount: 200 });
  await order("again", 400, { roomId: null });
  await order("recent", 959.9, { userId: "pending", roomId: direct });
  await order("ignored", 949, { userId: "tester", roomId: null });
  await order("later", 1000);
  await db.insert(coupons).values({ code: "PUBLIC", title: "표시", reward: 0 });
  await db.insert(couponRedemptions).values({ code: "PUBLIC", userId: "reader", orderId: "first", usedAt: at(100) });
  await db.insert(pointLots).values({
    userId: "reader", amount: 50, remaining: 10, source: "referral", kind: "bonus", rewardOrderId: "first", createdAt: at(100),
  });
  await db.insert(starTransactions).values([50, -10].map(amount => ({
    userId: "maker", orderId: "first", type: "fan", amount, balanceAfter: 100, createdAt: at(101),
  })));
  await db.insert(pointTransactions).values([
    { userId: "reader", characterId: work.id, type: "chat", amount: -120, bonusAmount: -21, createdAt: at(110), balanceAfter: 0 },
    { userId: "reader", characterId: work.id, type: "chat", amount: -30, createdAt: at(160), balanceAfter: 0 },
    { userId: "reader", characterId: work.id, type: "refund", amount: 30, createdAt: at(161), balanceAfter: 30 },
  ]);
  await db.insert(creatorEarnings).values({ day: "2025-01-05", characterId: work.id, creatorId: "maker",
    stars: 50, paidSpent: 198, createdAt: at(130) });
  await db.insert(aiUsage).values([
    { userId: "reader", roomId: target, kind: "chat", modelId: "demo", characterId: work.id, createdAt: at(24), paidDrips: 0, usdCost: 0.03 },
    { userId: "reader", roomId: target, kind: "chat", modelId: "demo", characterId: work.id, createdAt: at(110), paidDrips: 99, usdCost: 0.1 },
    { userId: "copied", roomId: ownRoom, kind: "chat", modelId: "demo", characterId: own.id, createdAt: at(44.6), paidDrips: 500, usdCost: 10 },
    { kind: "chat", modelId: "demo", characterId: work.id, note: "guest", createdAt: at(22.1), usdCost: 0.02 },
  ]);
  const ua = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148";
  for (const agent of [ua, ua, "curl/1"]) await countSocialReturn({ provider: "kakao", outcome: "state" }, agent, at(12));
  const data = await run();
  const v = data.entries.find(e => e.dimension === "total")!;
  const c = data.cohorts.find(e => e.dimension === "total")!;
  assert.deepEqual([v.browsers, v.interaction, v.send, v.suggested, v.reply, v.guestMs, v.challenge, v.recovered], [3,1,1,1,1,800,1,1]);
  assert.deepEqual([c.members, c.linked, c.transfer, c.early, c.transferSent, c.transferReply, c.own, c.sent, c.answered, c.five], [4,2,2,1,1,1,1,2,2,1]);
  assert.deepEqual([c.ready24, c.reply24, c.five24, c.readyD1, c.activeD1, c.returned], [2,1,1,2,1,1]);
  assert.deepEqual([c.ordered,c.buyers,c.firstNet,c.ready7,c.bought7,c.ready30,c.repeat30,c.coupon,c.net,c.usd,c.used,c.spend], [2,2,1800,2,1,1,1,1,2800,0.13,1,99]);
  assert.deepEqual([c.firstCost, c.priorCost, c.makerStars, c.fanStars, c.unsettled, c.invited], [0.03, 0.03, 25, 40, 0, 1]);
  assert.equal(data.cohorts.find(e => e.label.endsWith("version_b"))?.net, 1800);
  assert.equal(data.cohorts.some(e => e.label.endsWith("version_a") || e.label.endsWith("later_ad")), false);
  assert.equal(data.cohorts.find(e => e.label.startsWith("maker_"))?.members, 1);
  assert.equal(data.cohorts.find(e => e.label.includes("인앱"))?.transferReply, 1);
  assert.deepEqual([v.input, v.suggestions, v.inputMs], [1,1,872]);
  const a = data.actions;
  assert.deepEqual([a.later,a.method,a.price,a.freeOnly],[1,1,0,0]);
  assert.deepEqual([a.roomCouponVisible,a.roomVerify,a.roomCouponError,a.storeCouponVisible,
    a.storeAttempt,a.storeRegistered,a.storeProduct,a.storeConsent],[1,1,0,1,1,1,1,0]);
  assert.deepEqual([a.low,a.product,a.minimum,a.offer,a.success,a.transferred,a.returnedMembers,a.existingReply], [0,1,1,1,1,3,1,1]);
  assert.deepEqual([a.testOffer,a.afterOffer,a.ordersAfterOffer,c.offered,c.selected,c.accepted], [1,1,1,1,1,0]);
  const s = data.sales;
  assert.deepEqual([s.orders,s.paid,s.refunds,s.net,s.tests,s.roomPaid,s.observed,s.resumed,s.used,s.guestCost], [5,3,1200,2800,1,2,1,1,1,0.02]);
  assert.deepEqual(data.callbacks, [{ provider: "kakao", device: "mobile", total: 2, session: 0, consent: 0, denied: 0, state: 2, errors: 0 }]);
  assert.doesNotMatch(JSON.stringify(data), /원문비공개|테스트 상품|@example.invalid|\/chat\/|review.areun/);
  await db.delete(chatRooms).where(eq(chatRooms.id, target));
  const [saved] = await db.select().from(orders).where(eq(orders.id, "first"));
  assert.equal(saved.roomId, null);
  assert.equal(saved.amount, 1000);
});

test("외부 인증 후 서버에서 이관된 방문만 보완하며 중복 계정과 인증 전환 링크를 건너뛴다", async () => {
  const { AD_WORK } = await import("@/lib/guest/scenes");
  await db.insert(user).values({id:"cross",name:"별칭",email:"cross@example.invalid",createdAt:at(52)});
  await db.insert(analyticsSessions).values([
    {id:"source",visitorId:"source",consent:true,startedAt:at(51),landingPath:"/character/"+AD_WORK,
      utmSource:"instagram",utmMedium:"paid_social",utmCampaign:"areun_ig_dec26",utmContent:"chae_reel_a",utmTerm:"traffic_feed"},
    {id:"callback",visitorId:"callback",userId:"cross",consent:true,startedAt:at(51.7),landingPath:"/signup",
      utmSource:"instagram",utmMedium:"paid_social",utmCampaign:"areun_ig_dec26",utmContent:"browser_switch",utmTerm:"private_term"},
  ]);
  const [work] = await db.insert(characters).values({creatorId:"maker",name:"이관 테스트"}).returning();
  const [r] = await db.insert(chatRooms).values({userId:"cross",characterId:work.id,createdAt:at(52.2),guestTurns:2}).returning();
  const find = async () => (await readerFunnel(at(50),at(54))).cohorts.filter(c => c.dimension === "source");
  assert.ok(!(await find()).some(c=>c.label.includes("chae_reel_a") || c.label.includes("private_term")));
  await db.insert(adGuestTrials).values({sessionId:"source",userId:"cross",roomId:r.id,firstAt:at(51.2),importedThrough:at(52.2)});
  const rows = await find();
  assert.equal(rows.length,1);
  assert.equal(rows[0].members,1);
  assert.ok(rows[0].label.endsWith("chae_reel_a · traffic_feed"));

  // 같은 브라우저의 인증 복귀에도 소재가 남지만 세트 표식은 사라질 수 있다.
  for (const landingPath of ["/login", "/signup"]) {
    await db.update(analyticsSessions).set({
      landingPath, utmContent: "chae_reel_a", utmTerm: "",
    }).where(eq(analyticsSessions.id, "callback"));
    const [source] = await find();
    assert.equal(source.label, rows[0].label, landingPath);
  }

  // 실제 방문이 다른 계정으로 바뀌었다면 이관 기록만으로 그 출처를 차지하지 않는다.
  await db.update(analyticsSessions).set({ userId: "returning" }).where(eq(analyticsSessions.id, "source"));
  const [fallback] = await find();
  assert.equal(fallback.members, 1);
  assert.ok(fallback.label.endsWith("chae_reel_a"));
});

test("다른 기기에서 내부 계정으로 이관된 익명 광고 방문은 독자 방문에서도 제외한다", async () => {
  const { AD_WORK } = await import("@/lib/guest/scenes");
  await db.insert(user).values({
    id: "internal-admin", name: "관리자", email: "internal-admin@example.invalid", role: "admin", createdAt: at(195),
  });
  await db.insert(analyticsSessions).values({
    id: "internal-transfer", visitorId: "anonymous-visitor", consent: true, startedAt: at(200),
    landingPath: "/character/" + AD_WORK, utmSource: "youtube", utmMedium: "paid_social",
    utmCampaign: "chae_xmas26_shorts", utmContent: "return_dialogue",
  });
  const count = async () => (await readerFunnel(at(199), at(202))).entries.find(e => e.dimension === "total")!.browsers;
  assert.equal(await count(), 1);
  await db.insert(adGuestTrials).values({
    sessionId: "internal-transfer", userId: "internal-admin", firstAt: at(200.1), importedThrough: at(200.5),
  });
  assert.equal(await count(), 0);
});
