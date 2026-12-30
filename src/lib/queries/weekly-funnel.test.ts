import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { migrate } from "drizzle-orm/pglite/migrator";
import { db, closeDb, getDb } from "@/db";
import { adGuestTrials, aiUsage, analyticsEvents, analyticsSessions, betaCreatorRecipients, characters, chatRooms, orders, user } from "@/db/schema";
import { biggestStop, isMeasured, passage, rate, recentWeeks, STEPS, type StepKey, type Week } from "@/lib/weekly-steps";
import { weeklyFunnel } from "./weekly-funnel";

delete process.env.DATABASE_URL;
process.env.PGLITE_DIR = "memory://";
process.env.ANALYTICS_INTERNAL_USER_IDS = "staff";
process.env.MOBILE_REVIEW_USER_IDS = "[]";
before(() => migrate(getDb() as Parameters<typeof migrate>[0], { migrationsFolder: "./drizzle" }));
after(closeDb);

// 2027-01-04는 월요일이다. at(일, 시)는 그 주 월요일 0시(한국 시간)부터 센다.
const monday = +new Date("2027-01-04T00:00:00+09:00");
const at = (day: number, hour = 12) => new Date(monday + (day * 24 + hour) * 3_600_000);
const until = at(15);
const run = () => weeklyFunnel(3, until);
const step = (key: StepKey) => STEPS.find(s => s.key === key)!;

test("한국 시간 월요일에 주를 나누고 7일을 지켜본 주만 확정한다", () => {
  assert.deepEqual(recentWeeks("2027-01-19", 3), [
    { start: "2027-01-18", end: "2027-01-24", current: true, settled: false },
    { start: "2027-01-11", end: "2027-01-17", current: false, settled: false },
    { start: "2027-01-04", end: "2027-01-10", current: false, settled: true },
  ]);
  assert.equal(recentWeeks("2027-01-18", 1)[0].start, "2027-01-18");
  assert.equal(recentWeeks("2027-01-24", 1)[0].start, "2027-01-18");
  assert.equal(isMeasured(step("send"), { end: "2026-12-20" }), false);
  assert.equal(isMeasured(step("send"), { end: "2026-12-27" }), true);
});

test("기록이 하나도 없고 아직 없는 이벤트여도 빈 값으로 나온다", async () => {
  const data = await run();
  assert.equal(data.weeks.length, 3);
  assert.deepEqual(data.weeks[0].cells, {});
  assert.deepEqual([data.methods, data.coupons, data.makers.size], [[], [], 0]);
  assert.equal(biggestStop(data.weeks[2], "before"), null);
  assert.deepEqual(passage(step("visit"), data.weeks[2])!.stopped, 0);
});

test("주별 고유 인원과 이어진 인원을 세고 관리자·제작자·수집기·시험 결제를 뺀다", async () => {
  const accounts: Record<string, Date> = {
    reader: at(1, 15), direct: at(2), late: at(6, 20), old: at(-40),
    staff: at(1), boss: at(1), owner: at(1), picked: at(1), founder: at(1),
  };
  await db.insert(user).values(Object.entries(accounts).map(([id, createdAt]) => ({
    id, name: id, email: id + "@example.invalid", createdAt,
    role: id === "boss" ? "admin" : "user", foundingStatus: id === "founder" ? "active" : "",
  })));
  await db.insert(betaCreatorRecipients).values({ emailHash: "picked", grantedUserId: "picked" });
  const [work] = await db.insert(characters).values({ creatorId: "owner", name: "작품" }).returning();
  const visit = (id: string, visitorId: string, startedAt: Date, extra: Partial<typeof analyticsSessions.$inferInsert> = {}) =>
    db.insert(analyticsSessions).values({ id, visitorId, consent: true, startedAt, landingPath: "/", country: "KR", ...extra });
  await visit("s1", "phone", at(1, 10));
  await visit("s1b", "phone", at(1, 14), { userId: "reader" });
  await visit("s1c", "phone", at(8), { userId: "reader" });
  await visit("s2", "direct", at(2, 11), { userId: "direct" });
  await visit("s3", "gone", at(3));
  await visit("s4", "app", at(6, 18));
  await visit("s5", "off", at(3), { consent: false });
  await visit("m1", "maker", at(3), { userId: "owner" });
  await visit("m2", "maker", at(4));
  await visit("m3", "founder", at(4), { userId: "founder" });
  await visit("m4", "picked-app", at(4));
  await visit("a1", "admin", at(4), { userId: "boss" });
  await visit("a2", "office", at(4), { userId: "staff" });
  await visit("ad-app", "ad-app", at(3), { utmSource: "tiktok", utmMedium: "paid_social", utmCampaign: "xmas26_carousel", referrerHost: "www.pangleglobal.com" });
  await visit("bot", "bot", at(4), { country: "US", device: "desktop", os: "Linux", browser: "Chrome", landingPath: "/tags", events: 0 });
  await db.insert(adGuestTrials).values([
    { sessionId: "s4", userId: "late", completedAt: at(6, 19) },
    { sessionId: "m4", userId: "picked", completedAt: at(4) },
  ]);

  let n = 0;
  const event = (sessionId: string, name: string, createdAt: Date, props: Record<string, unknown> = {}) =>
    db.insert(analyticsEvents).values({ id: "e" + ++n, sessionId, type: "event", name, path: "/", props, createdAt });
  await event("s1", "guest_first_send", at(1, 11), { suggested: true });
  await event("s1", "guest_first_reply", at(1, 11));
  for (let turn = 1; turn <= 5; turn++) await event("s1", "guest_reply_visible", at(1, 12), { turn });
  await event("s4", "guest_first_send", at(6, 18));
  // 무료 답변을 두 작품에서 나눠 쓰면 한 작품의 다섯 번째 답변은 없다.
  await event("s4", "guest_reply_visible", at(6, 18), { turn: 2 });
  await event("s4", "guest_reply_visible", at(6, 19), { turn: 3 });
  await event("s4", "guest_signup_prompt", at(6, 19));
  await event("m2", "guest_first_send", at(4));
  await event("ad-app", "guest_first_send", at(3));
  await event("ad-app", "guest_signup_prompt", at(3));
  await event("s1b", "room_low", at(3), { empty: false });
  await event("s1b", "room_low", at(4), { empty: true });
  await event("s1b", "room_product_select", at(4, 13), { amount: 1000 });
  await event("s2", "store_product_select", at(4), { amount: 1000, test: true });
  await event("s1c", "room_insufficient", at(8, 13));
  await event("s1b", "room_checkout_consent", at(4, 13), { coupon: "use" });
  await event("s1b", "pay_window_open", at(4, 13), { method: "kakaopay", gateway: "toss", test: false });
  await event("s1b", "pay_result", at(4, 14), { method: "kakaopay", gateway: "toss", outcome: "paid", test: false });
  await event("s2", "pay_window_open", at(4, 13), { method: "card", gateway: "toss", test: true });
  await event("m1", "pay_window_open", at(4, 13), { method: "card", test: false });

  const [room] = await db.insert(chatRooms).values({ userId: "reader", characterId: work.id, createdAt: at(1, 15) }).returning();
  const reply = (userId: string | null, createdAt: Date, extra = {}) =>
    db.insert(aiUsage).values({ userId, roomId: room.id, characterId: work.id, kind: "chat", modelId: "demo", createdAt, ...extra });
  await reply("reader", at(1, 16));
  await reply("reader", at(8));
  await reply("direct", at(2, 13), { ok: false });
  await reply("old", at(-39));
  await reply("old", at(3));
  await reply(null, at(1), { note: "guest" });
  const order = (id: string, userId: string, createdAt: Date, extra: Partial<typeof orders.$inferInsert> = {}) =>
    db.insert(orders).values({ id, userId, createdAt, kind: "charge", productId: "p", orderName: "상품", amount: 1000, provider: "firstpay", ...extra });
  await order("ok", "reader", at(4, 13), { status: "paid", paidAt: at(4, 14) });
  await order("again", "reader", at(5), { status: "failed" });
  await order("refunded", "old", at(5), { status: "paid", paidAt: at(5), refundedAmount: 1000 });
  await order("test", "direct", at(5), { status: "paid", paidAt: at(5), provider: "firstpay_test" });
  await order("auto", "direct", at(5), { status: "paid", paidAt: at(5), auto: true });
  await order("maker", "owner", at(5), { status: "paid", paidAt: at(5) });

  const { weeks: [, next, week], methods, coupons, makers } = await run();
  assert.equal(week.start, "2027-01-04");
  assert.deepEqual(week.cells, {
    visit: { people: 4, moved: 2, skipped: 1 },
    send: { people: 2, moved: 2, skipped: 0 },
    // 다른 기기에서 가입해도 서버의 체험 이관 기록이 있으면 이어진다.
    five: { people: 2, moved: 2, skipped: 0 },
    join: { people: 3, moved: 1, skipped: 0 },
    chat: { people: 1, moved: 1, skipped: 0 },
    low: { people: 1, moved: 1, skipped: 0 },
    select: { people: 1, moved: 1, skipped: 0 },
    pay: { people: 2, moved: 1, skipped: 0 },
    paid: { people: 1, moved: 0, skipped: 0 },
  });
  assert.deepEqual(next.cells, { visit: { people: 1, moved: 0, skipped: 0 }, low: { people: 1, moved: 0, skipped: 0 } });
  assert.equal(makers.get("2027-01-04"), 3);
  assert.deepEqual(methods, [{ week: "2027-01-04", method: "kakaopay", opened: 1, paid: 1, canceled: 0, failed: 0 }]);
  assert.deepEqual(coupons, [{ week: "2027-01-04", choice: "use", people: 1 }]);

  const before = biggestStop(week, "before")!;
  assert.deepEqual([before.from.key, before.to.key, before.stopped], ["visit", "send", 1]);
  const later = biggestStop(week, "after")!;
  assert.deepEqual([later.from.key, later.to.key, later.base, later.stopped], ["join", "chat", 3, 2]);
});

test("시계 오차는 브라우저가 남긴 행동에만 봐주고 서버 기록끼리는 순서를 지킨다", async () => {
  // 일요일 밤에 승인되고 월요일 0시 직후 새 주문이 실패하면, 앞 주의 승인이 새 주의 전환이 되지 않는다.
  await db.insert(user).values({ id: "payer", name: "payer", email: "payer@example.invalid", createdAt: at(22) });
  const charge = { userId: "payer", kind: "charge" as const, productId: "p", orderName: "상품", amount: 1000, provider: "firstpay" };
  await db.insert(orders).values([
    { ...charge, id: "sunday", createdAt: at(27, 23.9), status: "paid", paidAt: at(27, 23.95) },
    { ...charge, id: "monday", createdAt: at(28, 0.1), status: "failed" },
  ]);
  // 기기 시계가 늦으면 첫 전송이 방문보다 먼저 남는다.
  await db.insert(analyticsSessions).values({ id: "slow", visitorId: "slow", consent: true, startedAt: at(29), landingPath: "/", country: "KR" });
  await db.insert(analyticsEvents).values({ id: "slow-send", sessionId: "slow", type: "event", name: "guest_first_send", path: "/", props: {}, createdAt: at(29, 11.9) });

  const { weeks: [week, previous] } = await weeklyFunnel(2, at(34));
  assert.deepEqual(previous.cells.pay, { people: 1, moved: 1, skipped: 0 });
  assert.deepEqual(week.cells.pay, { people: 1, moved: 0, skipped: 0 });
  assert.deepEqual(week.cells.visit, { people: 1, moved: 1, skipped: 0 });
});

test("측정하지 않은 주는 0명으로 비교하지 않고 표본이 작으면 비율을 내지 않는다", () => {
  const week: Week = { start: "2026-12-14", end: "2026-12-20", current: false, settled: true, cells: { visit: { people: 900, moved: 0, skipped: 3 } } };
  assert.equal(passage(step("visit"), week), null);
  assert.equal(biggestStop(week, "before"), null);
  assert.equal(passage(step("paid"), week), null);
  assert.deepEqual([rate(3, 4), rate(15, 30), rate(0, 30)], [null, 50, 0]);
});
