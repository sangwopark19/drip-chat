import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { pathToFileURL } from "node:url";
import { after, before, test } from "node:test";
import { migrate } from "drizzle-orm/pglite/migrator";
import { closeDb, db, getDb } from "@/db";
import { adDailyCosts, adGuestTrials, aiUsage, analyticsEvents, analyticsSessions, betaCreatorRecipients, characters, chatRooms, orders, user } from "@/db/schema";
import { CREATIVES } from "@/lib/ads/creatives";
import { summaryRange } from "@/lib/analytics/summary";
import { AD_WORK } from "@/lib/guest/scenes";
import { kstDay, shiftDay } from "@/lib/points";
export async function connection() {}

process.env.PGLITE_DIR = "memory://";
process.env.ANALYTICS_INTERNAL_USER_IDS = "";
process.env.MOBILE_REVIEW_USER_IDS = "[]";
delete process.env.DATABASE_URL;
let summary: typeof import("./analytics-summary").analyticsSummary;
let dashboard: typeof import("./admin").adminDashboard;
let funnel: typeof import("./reader-funnel").readerFunnel;
let acquisition: typeof import("./ad-acquisition").adAcquisition;
before(async () => {
  const hooks = registerHooks({
    resolve(id, context, next) {
      if (id === "next/server") return { shortCircuit: true, url: pathToFileURL(__filename).href };
      return next(id, context);
    },
  });
  try {
    summary = (await import("./analytics-summary")).analyticsSummary;
    dashboard = (await import("./admin")).adminDashboard;
    funnel = (await import("./reader-funnel")).readerFunnel;
    acquisition = (await import("./ad-acquisition")).adAcquisition;
  } finally {
    hooks.deregister();
  }
  await migrate(getDb() as Parameters<typeof migrate>[0], { migrationsFolder: "./drizzle" });
});
after(closeDb);

const today = kstDay(), yesterday = shiftDay(today, -1);
const AFFILIATE = { utmMedium: "paid_social", utmSource: "tiktok", utmCampaign: "xmas26_carousel", referrerHost: "www.pangleglobal.com" };
const at = (day: string, time = "00:00:00") => new Date(`${day}T${time}+09:00`);

test("오늘을 넣은 기간과 어제, 누적의 시작·끝과 견줄 기간을 한국 날짜로 정한다", () => {
  const now = new Date("2027-01-10T00:30:00+09:00");
  assert.deepEqual(summaryRange("1", now), { start: "2027-01-10", end: "2027-01-10", days: 1, previous: "2027-01-09" });
  assert.deepEqual(summaryRange("yesterday", now), { start: "2027-01-09", end: "2027-01-09", days: 1, previous: "2027-01-08" });
  assert.deepEqual(summaryRange("7", now), { start: "2027-01-04", end: "2027-01-10", days: 7, previous: "2026-12-28" });
  assert.deepEqual(summaryRange("all", now), { start: null, end: "2027-01-10", days: null, previous: null });
});

test("기록이 없으면 0과 빈 표로 나오고 광고비는 0원으로 꾸미지 않는다", async () => {
  const d = await summary("7");
  assert.deepEqual([d.visitors, d.trials, d.signups, d.chatted, d.money.revenue, d.sources.length], [0, 0, 0, 0, 0, 0]);
  assert.deepEqual([d.ads.spend, d.ads.cpa, d.ads.overall], [null, null, null]);
  assert.equal(d.daily.length, 7);
  assert.equal((await summary("all")).from, today);
});

test("방문·가입·결제·광고비를 한 기준으로 세고 독자 전환·광고비·가입·대시보드와 같은 수를 낸다", async () => {
  const joined: Record<string, Date> = {
    meta: at(yesterday, "10:00:00"), shorts: at(yesterday, "11:00:00"), search: at(yesterday, "12:00:00"), lost: at(yesterday, "13:00:00"),
    maker: at(yesterday, "14:00:00"), old: at(shiftDay(today, -9), "09:00:00"),
    cohort: at(yesterday, "09:00:00"), picked: at(yesterday, "09:00:00"), boss: at(yesterday, "09:00:00"), seed: at(yesterday, "09:00:00"),
  };
  await db.insert(user).values(Object.entries(joined).map(([id, createdAt]) => ({
    id, name: id, createdAt, email: id + (id === "seed" ? "@drip.local" : "@example.invalid"),
    role: id === "boss" ? "admin" : "user", foundingCohort: id === "cohort" ? 1 : null,
  })));
  await db.insert(betaCreatorRecipients).values({ emailHash: "picked", grantedUserId: "picked" });
  // 출시 뒤 작품을 만든 회원은 가입 수에 남는다.
  const [work] = await db.insert(characters).values({ creatorId: "maker", name: "작품" }).returning();

  const paid = (key: keyof typeof CREATIVES) => ({
    utmMedium: "paid_social", utmSource: CREATIVES[key].source, utmCampaign: CREATIVES[key].campaign, utmContent: key, landingPath: "/character/" + AD_WORK,
  });
  let n = 0;
  const visit = (visitorId: string, startedAt: Date, extra: Partial<typeof analyticsSessions.$inferInsert> = {}) =>
    db.insert(analyticsSessions).values({ id: extra.id ?? "s" + ++n, visitorId, startedAt, consent: true, landingPath: "/", country: "KR", ...extra });
  // 검색으로 먼저 왔다가 광고로 다시 온 회원의 가입은 광고, 방문자는 처음 온 곳에 넣는다.
  await visit("phone", at(yesterday, "08:00:00"), { referrerHost: "google.com" });
  await visit("phone", at(yesterday, "09:30:00"), { ...paid("chae_reel_a"), userId: "meta" });
  await visit("app", at(yesterday, "10:30:00"), { ...paid("return_dialogue"), id: "inapp" });
  await visit("chrome", at(yesterday, "10:50:00"), { landingPath: "/signup", userId: "shorts" });
  await visit("laptop", at(yesterday, "11:50:00"), { referrerHost: "m.search.naver.com", userId: "search" });
  // 직접 온 첫 방문보다 출처를 아는 방문을 쓴다.
  await visit("gall", at(yesterday, "15:00:00"), { id: "gallery" });
  await visit("gall", at(yesterday, "16:00:00"), { utmSource: "dc_yeo" });
  await visit("post", at(yesterday, "15:00:00"), { referrerHost: "l.instagram.com" });
  await visit("back", at(yesterday, "15:00:00"), { referrerHost: "accounts.google.com" });
  await visit("clip", at(yesterday, "15:00:00"), { ...paid("ugc_box_a") });
  // 틱톡 제휴 앱에서 온 방문은 따로 세고, 다른 길로도 온 브라우저는 방문자에 남긴다.
  await visit("ad-app", at(yesterday, "15:00:00"), { ...AFFILIATE, id: "ad-app" });
  await visit("laptop", at(yesterday, "07:00:00"), AFFILIATE);
  await visit("ad-app-old", at(shiftDay(today, -9), "08:00:00"), AFFILIATE);
  await visit("off", at(yesterday, "15:00:00"), { consent: false });
  await visit("desk", at(yesterday, "15:00:00"), { userId: "boss" });
  await visit("before", at(shiftDay(today, -9), "08:00:00"));
  await db.insert(adGuestTrials).values({ sessionId: "inapp", userId: "shorts", firstAt: at(yesterday, "10:31:00") });
  await db.insert(analyticsEvents).values(["inapp", "inapp", "ad-app"].map((sessionId, i) => ({
    id: "send" + i, sessionId, type: "event", name: "guest_first_send", path: "/", createdAt: at(yesterday, "10:31:00"),
  })));

  const [room] = await db.insert(chatRooms).values({ userId: "meta", characterId: work.id }).returning();
  await db.insert(aiUsage).values([
    { userId: "meta", roomId: room.id, kind: "chat", modelId: "demo", createdAt: at(yesterday, "10:10:00") },
    { userId: "shorts", roomId: room.id, kind: "chat", modelId: "demo", ok: false, createdAt: at(yesterday, "11:10:00") },
    { userId: null, roomId: room.id, kind: "chat", modelId: "demo", note: "guest", createdAt: at(yesterday, "10:32:00") },
  ]);
  const order = (id: string, userId: string, amount: number, extra: Partial<typeof orders.$inferInsert> = {}) => ({
    id, userId, amount, kind: "charge", productId: "p", orderName: "상품", provider: "firstpay", status: "paid", paidAt: at(yesterday, "18:00:00"), ...extra,
  });
  await db.insert(orders).values([
    order("new", "meta", 1000), order("again", "meta", 5000, { refundedAmount: 2000 }), order("returning", "old", 3000),
    order("creator", "cohort", 700), order("refunded", "search", 1000, { refundedAmount: 1000 }), order("test", "search", 1000, { provider: "toss_test" }),
    order("failed", "search", 1000, { status: "failed", paidAt: null }), order("earlier", "old", 400, { paidAt: at(shiftDay(today, -9), "12:00:00") }),
  ]);
  await db.insert(adDailyCosts).values([
    { day: yesterday, creative: "chae_reel_a", amount: 900 }, { day: yesterday, creative: "return_dialogue", amount: 300 },
    { day: today, creative: "chae_reel_a", amount: 0 }, { day: today, creative: "return_dialogue", amount: 0 },
  ]);

  const d = await summary("7");
  assert.deepEqual([d.visitors, d.affiliate, d.trials, d.signups, d.chatted], [8, 1, 1, 5, 1]);
  assert.deepEqual(d.money, { buyers: 3, orders: 4, revenue: 7700, fresh: 1, outside: 700 });
  assert.deepEqual(Object.fromEntries(d.sources.map(r => [r.source, [r.visitors, r.signups, r.spend, r.cpa]])), {
    direct: [2, 2, null, null], search: [2, 1, null, null], meta_ad: [0, 1, 900, 900], youtube_ad: [1, 1, 300, 300],
    community: [1, 0, null, null], social: [1, 0, null, null], tiktok_ad: [1, 0, null, null],
  });
  assert.equal(d.sources.reduce((sum, r) => sum + r.visitors, 0), d.visitors);
  assert.equal(d.sources.reduce((sum, r) => sum + r.signups, 0), d.signups);
  assert.deepEqual([d.ads.spend, d.ads.signups, d.ads.cpa, d.ads.overall], [1200, 2, 600, 240]);
  assert.deepEqual(d.before && [d.before.visitors, d.before.signups, d.before.revenue], [1, 1, 400]);
  assert.deepEqual([d.daily[1].day, d.daily[1].visitors, d.daily[1].signups, d.daily[1].spend, d.daily[1].revenue], [yesterday, 8, 5, 1200, 7700]);

  // 같은 질문에 화면마다 다른 답이 나오지 않는지 고정한다.
  const since = shiftDay(today, -6);
  const [readers, ads, home] = [await funnel(at(since)), await acquisition(since, today, true), await dashboard()];
  const entry = readers.entries.find(r => r.dimension === "total")!;
  assert.deepEqual([d.visitors, d.trials], [entry.browsers, entry.send]);
  assert.equal(d.signups, ads.members!.signups);
  assert.equal(d.sources.filter(r => r.source === "meta_ad" || r.source === "youtube_ad").reduce((sum, r) => sum + r.signups, 0), ads.members!.linked);
  assert.deepEqual([d.ads.spend, d.ads.cpa, d.ads.overall], [ads.report.total.spend, ads.report.total.cpa, ads.members!.cpa]);
  assert.deepEqual([home.signups.week, home.signups.accounts], [d.signups, 10]);
  assert.deepEqual([home.revenue.week, home.revenue.weekOrders - 1], [d.money.revenue, d.money.orders]);

  const day = await summary("yesterday");
  // 어제 들어온 방문이 자정 뒤에 보낸 체험은 어제 수에 넣지 않는다.
  await db.insert(analyticsEvents).values({ id: "midnight", sessionId: "gallery", type: "event", name: "guest_first_send", path: "/", createdAt: at(today) });
  assert.equal((await summary("yesterday")).trials, day.trials);
  const week = await summary("7");
  assert.equal(week.trials, d.trials + 1);
  // 어제만 고른 숫자와 날짜별 표의 어제가 같다.
  assert.deepEqual(week.daily[1], day.daily[0]);
  assert.deepEqual([day.daily[0].visitors, day.daily[0].trials, day.daily[0].signups, day.daily[0].revenue, day.daily[0].spend],
    [day.visitors, day.trials, day.signups, day.money.revenue, day.ads.spend]);
  assert.deepEqual([day.from, day.end, day.visitors, day.signups, day.ads.cpa, day.daily.length], [yesterday, yesterday, 8, 5, 600, 1]);
  const all = await summary("all");
  assert.equal(all.affiliate, 2);
  assert.deepEqual([all.from, all.visitors, all.signups, all.money.revenue, all.before], [shiftDay(today, -9), 9, 6, 8100, null]);
  assert.equal(all.signups, home.signups.total);
});

test("오늘은 어제의 같은 시각까지와 견주고 기간 밖의 광고 방문도 가입 24시간 안이면 잇는다", async () => {
  const now = Date.now();
  const time = now - +at(today);
  // 자정 직후에는 '이 시각 전'과 '오늘'을 함께 만들 수 없다.
  if (time < 120_000 || time > 86_280_000) return;
  await db.insert(user).values([
    { id: "early", createdAt: new Date(now - 86_400_000 - 60_000) }, { id: "late", createdAt: new Date(now - 86_400_000 + 60_000) },
    { id: "night", createdAt: new Date(+at(today) + 60_000) },
  ].map(r => ({ ...r, name: r.id, email: r.id + "@example.invalid" })));
  await db.insert(analyticsSessions).values({
    id: "eve", visitorId: "eve", userId: "night", consent: true, startedAt: at(yesterday, "23:50:00"), landingPath: "/signup",
    utmMedium: "paid_social", utmSource: "instagram", utmCampaign: CREATIVES.chae_reel_a.campaign, utmContent: "chae_reel_a",
  });
  const d = await summary("1");
  const cutoff = new Date(now - 86_400_000);
  const before = (await db.select().from(user)).filter(u => u.role === "user" && u.createdAt >= at(yesterday) && u.createdAt < cutoff
    && !["cohort", "picked", "seed", "late"].includes(u.id)).length;
  assert.equal(d.signups, 1);
  assert.equal(d.before!.signups, before);
  assert.deepEqual(d.sources.map(r => [r.source, r.visitors, r.signups]), [["meta_ad", 0, 1]]);
  assert.equal(d.visitors, 0);
});

test("제휴 앱에서 온 사람이 가입하면 방문자에는 넣지 않아도 가입과 출처는 남긴다", async () => {
  const day = shiftDay(today, -3), before = await summary("7");
  await db.insert(user).values({ id: "joiner", name: "joiner", email: "joiner@example.invalid", createdAt: at(day, "10:00:00") });
  await db.insert(analyticsSessions).values({
    id: "joiner", visitorId: "joiner", userId: "joiner", consent: true, startedAt: at(day, "09:50:00"), landingPath: "/", ...AFFILIATE,
  });
  const d = await summary("7");
  const tiktok = (s: typeof d) => s.sources.find(r => r.source === "tiktok_ad")?.signups ?? 0;
  assert.deepEqual([d.visitors, d.affiliate, d.signups, tiktok(d)], [before.visitors, before.affiliate + 1, before.signups + 1, tiktok(before) + 1]);
});
