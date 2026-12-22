import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { pathToFileURL } from "node:url";
import { after, before, test } from "node:test";
import { migrate } from "drizzle-orm/pglite/migrator";
import { closeDb, db, getDb } from "@/db";
import { analyticsEvents, analyticsSessions, characters, chatRooms, couponRedemptions, coupons, messages, orders, user } from "@/db/schema";
export async function connection() {}
let adConversions: typeof import("./ad-conversions").adConversions;

process.env.PGLITE_DIR = "memory://";
delete process.env.DATABASE_URL;
before(async () => {
  const hooks = registerHooks({
    resolve(id, context, next) {
      if (id === "next/server") return { shortCircuit: true, url: pathToFileURL(__filename).href };
      return next(id, context);
    },
  });
  try {
    ({ adConversions } = await import("./ad-conversions"));
  } finally {
    hooks.deregister();
  }
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  await migrate(getDb() as any, { migrationsFolder: "./drizzle" });
});
after(closeDb);

const epoch = Date.now() - 4 * 86_400_000;
const at = (hour: number) => new Date(epoch + hour * 3_600_000);

async function visit(id: string, hour: number, patch: Partial<typeof analyticsSessions.$inferInsert> = {}) {
  await db.insert(analyticsSessions).values({
    id, visitorId: id, consent: true, startedAt: at(hour), landingPath: "/", utmMedium: "paid_social",
    utmSource: "tiktok", utmCampaign: "winter", referrerHost: "tiktok.com", ...patch,
  });
}

test("캠페인별 방문은 브라우저 기준, 가입과 주문은 각각 최근 광고 한 곳에만 귀속한다", async () => {
  await db.insert(user).values(["new", "old", "later", "admin"].map((id) => ({
    id, name: id, email: id + "@example.test", role: id === "admin" ? "admin" : "user",
    createdAt: at(id === "new" ? 4 : id === "later" ? 25 : -1),
  })));
  await visit("guest", 1, { referrerHost: "www.pangleglobal.com", landingPath: "/events/christmas-gift" });
  await visit("optout", 2, { consent: false });
  await visit("anonymous", 1, { visitorId: null });
  await visit("admin", 2, { userId: "admin" });
  await visit("organic", 2, { utmMedium: "organic" });
  await visit("first", 1, { userId: "new", visitorId: "same" });
  await visit("second", 2, { userId: "new", visitorId: "same" });
  await visit("x", 3, { userId: "new", utmSource: "x" });
  await visit("old", 4, { userId: "old" });
  await visit("later", 1, { userId: "later" });
  await visit("return", 6, { userId: "new", utmSource: "x", landingPath: "/events/christmas-gift" });
  await visit("spoof", 1, { referrerHost: "nottiktok.com" });
  await db.insert(analyticsEvents).values([
    { id: "auto-home", sessionId: "guest", type: "event", path: "/events/christmas-gift", name: "ad_home_recovery" },
    { id: "auto-home-pv", sessionId: "guest", type: "pageview", path: "/" },
    { id: "pv", sessionId: "first", type: "pageview", path: "/" },
    { id: "pv2", sessionId: "first", type: "pageview", path: "/" },
    { id: "pv3", sessionId: "x", type: "pageview", path: "/signup" },
    { id: "seen", sessionId: "first", type: "event", path: "/", name: "ad_home_view" },
    { id: "cta", sessionId: "first", type: "event", path: "/", name: "ad_home_chat" },
    { id: "cta2", sessionId: "second", type: "event", path: "/", name: "ad_home_chat" },
    { id: "social", sessionId: "x", type: "event", path: "/signup", name: "auth_google_start" },
    { id: "click", sessionId: "x", type: "click", path: "/signup", props: { tx: "Google로 계속하기" } },
  ]);
  const [work] = await db.insert(characters).values({ creatorId: "old", name: "공개 작품" }).returning();
  const [room] = await db.insert(chatRooms).values({ userId: "new", characterId: work.id, createdAt: at(5) }).returning();
  await db.insert(messages).values([
    { id: "intro", roomId: room.id, content: "첫 장면", role: "assistant", createdAt: at(5) },
    { id: "copy", roomId: room.id, content: "분기 복사", role: "user", createdAt: at(4.5) },
    { id: "late", roomId: room.id, content: "다음 날", role: "user", createdAt: at(28) },
  ]);
  const before = await adConversions(at(0));
  assert.equal(before.length, 5);
  const tk = before.find((r) => r.placement === "틱톡")!;
  assert.deepEqual([tk.sessions, tk.browsers, tk.cardView, tk.chatClick, tk.continued, tk.signups], [4, 3, 1, 1, 0, 0]);
  const affiliate = before.find((r) => r.placement === "제휴 앱")!;
  assert.deepEqual([affiliate.browsers, affiliate.recovered, affiliate.continued], [1, 1, 0]);
  const x = before.find((r) => r.source === "x" && r.landing === "/")!;
  assert.deepEqual([x.signupPage, x.continued, x.googleStart, x.signups, x.chatted], [1, 1, 1, 1, 0]);
  await db.insert(messages).values({ id: "real", roomId: room.id, content: "답장", role: "user", createdAt: at(6) });
  async function pay(id: string, patch: Partial<typeof orders.$inferInsert>) {
    await db.insert(orders).values({
      id, userId: "new", kind: "charge", productId: "p", orderName: "충전", status: "paid",
      amount: 1000, paidAt: at(7), provider: "firstpay", ...patch,
    });
  }
  await pay("first", { paidAt: at(5) });
  await pay("partial", { refundedAmount: 200 });
  await pay("second", {});
  await pay("full", { refundedAmount: 1000 });
  await pay("outside", { paidAt: at(30) });
  await pay("existing", { userId: "old" });
  await pay("auto", { auto: true });
  await pay("pass", { kind: "pass" });
  for (const provider of ["firstpay_test", "mock", "toss_test"]) await pay(provider, { provider });
  await db.insert(coupons).values({ code: "BONUS", title: "쿠폰", reward: 0 });
  await db.insert(couponRedemptions).values({ code: "BONUS", userId: "new", usedAt: at(7), orderId: "partial" });
  const rows = await adConversions(at(0));
  const gift = rows.find((r) => r.source === "x" && r.landing === "/events/christmas-gift")!;
  assert.deepEqual([gift.signups, gift.payers, gift.couponPayers, gift.amount], [0, 1, 1, 1800]);
  const direct = rows.find((r) => r.source === "x" && r.landing === "/")!;
  assert.deepEqual([direct.chatted, direct.matureChats, direct.matureSignups], [1, 1, 1]);
  assert.equal(rows.find((r) => r.placement === "틱톡")?.amount, 1000);
  assert.equal(rows.reduce((sum, r) => sum + r.amount, 0), 3800);
  assert.deepEqual(await adConversions(at(31)), []);
});

test("인앱 Chrome 전환 시도·링크 도착을 Google 인증 시작과 구분한다", async () => {
  await visit("in-app", 40);
  await visit("chrome", 41, { utmContent: "browser_switch", landingPath: "/signup" });
  await db.insert(analyticsEvents).values([
    { id: "guide", sessionId: "in-app", type: "event", path: "/signup", name: "auth_browser_guide" },
    { id: "intent", sessionId: "in-app", type: "event", path: "/signup", name: "auth_chrome_open" },
    { id: "actual", sessionId: "chrome", type: "event", path: "/signup", name: "auth_google_start" },
  ]);
  const rows = await adConversions(at(39));
  const app = rows.find(r => r.placement === "틱톡")!;
  const external = rows.find(r => r.placement === "브라우저 전환 링크")!;
  assert.deepEqual([app.browserGuide, app.chromeOpen, app.googleStart], [1, 1, 0]);
  assert.deepEqual([external.browserGuide, external.chromeOpen, external.googleStart], [0, 0, 1]);
});

test("자동 이동 이후 다시 선택한 행사, 실제 로그인 폼과 24시간 미경과 가입을 구분한다", async () => {
  await db.insert(user).values({ id: "recent", name: "테스트", email: "recent@example.test", createdAt: at(95) });
  await visit("again", 94, { landingPath: "/events/christmas-gift", userId: "recent" });
  await visit("consents", 94, { utmSource: "x" });
  await db.insert(analyticsEvents).values([
    { id: "recovery", sessionId: "again", type: "event", path: "/events/christmas-gift", name: "ad_home_recovery", createdAt: at(94) },
    { id: "recovered", sessionId: "again", type: "pageview", path: "/", createdAt: at(94.1) },
    { id: "returned", sessionId: "again", type: "pageview", path: "/events/christmas-gift", createdAt: at(94.2) },
    { id: "login", sessionId: "consents", type: "pageview", path: "/login" },
    { id: "consent", sessionId: "consents", type: "event", path: "/login", name: "auth_social_consent" },
  ]);
  const rows = await adConversions(at(93));
  const back = rows.find(r => r.source === "tiktok")!;
  const consent = rows.find(r => r.source === "x")!;
  assert.deepEqual([back.continued, back.recovered, back.signups, back.matureSignups], [1, 1, 1, 0]);
  assert.deepEqual([consent.login, consent.loginForm, consent.consentPage], [1, 0, 1]);
});

test("교체 전후 같은 캠페인과 브라우저 전환을 나누고 인증 단계는 브라우저별 한 번만 센다", async () => {
  const campaign = { utmCampaign: "xmas26_carousel" };
  await visit("mixed", 86, campaign);
  await visit("only", 87, { ...campaign, utmContent: "tiktok_only_1216" });
  await visit("only2", 88, { ...campaign, utmContent: "tiktok_only_1216", visitorId: "only" });
  await visit("only-switch", 89, { ...campaign, utmContent: "tiktok_only_1216_browser_switch", landingPath: "/signup" });
  await db.insert(analyticsEvents).values([
    { id: "sdk", sessionId: "mixed", type: "event", name: "auth_kakao_talk", path: "/login" },
    { id: "sdk-timeout", sessionId: "mixed", type: "event", name: "auth_kakao_talk_timeout", path: "/login" },
    { id: "sdk-rejected", sessionId: "mixed", type: "event", name: "auth_kakao_talk_rejected", path: "/login" },
    { id: "web1", sessionId: "only", type: "event", name: "auth_kakao_web", path: "/signup" },
    { id: "web2", sessionId: "only2", type: "event", name: "auth_kakao_web", path: "/login" },
    { id: "fail1", sessionId: "only2", type: "event", name: "auth_social_redirect_error", path: "/login" },
    { id: "raw", sessionId: "only2", type: "event", name: "unexpected", path: "/login" },
    { id: "resume", sessionId: "only-switch", type: "event", name: "auth_google_resume", path: "/signup" },
  ]);
  const rows = (await adConversions(at(85))).filter(row => row.campaign === campaign.utmCampaign);
  assert.equal(rows.length, 3);
  const web = rows.find(row => row.tiktokOnly && row.landing === "/")!;
  assert.equal(web.browsers, 1);
  assert.deepEqual(web.steps, { auth_kakao_web: 1, auth_social_redirect_error: 1 });
  assert.deepEqual(rows.find(row => !row.tiktokOnly)?.steps, { auth_kakao_talk: 1, auth_kakao_talk_timeout: 1, auth_kakao_talk_rejected: 1 });
  assert.deepEqual(rows.find(row => row.tiktokOnly && row.placement === "브라우저 전환 링크")?.steps, { auth_google_resume: 1 });
});

test("같은 전환 화면에서 선물상자 A·B의 시작과 가입을 분리하고 마지막 소재에만 귀속한다", async () => {
  const campaign = { utmCampaign: "xmas26_carousel" };
  const external = { ...campaign, utmTerm: "browser_switch", landingPath: "/signup", referrerHost: "" };
  await db.insert(user).values(["box-new", "box-second"].map(id => ({
    id, name: id, email: id + "@example.test", createdAt: at(93),
  })));
  await visit("app-a", 89, { ...campaign, utmContent: "ugc_box_a" });
  await visit("app-b", 89, { ...campaign, utmContent: "ugc_box_b" });
  await visit("outside-a", 90, { ...external, utmContent: "ugc_box_a", userId: "box-new" });
  await visit("outside-b", 91, { ...external, utmContent: "ugc_box_b", userId: "box-new" });
  await visit("outside-a2", 92, { ...external, utmContent: "ugc_box_a", userId: "box-second" });
  await visit("unlisted", 90, { ...external, utmContent: "private" });
  await visit("no-consent", 90, { ...external, utmContent: "ugc_box_b", consent: false });
  await db.insert(analyticsEvents).values([
    { id: "k-guide", sessionId: "app-a", name: "auth_kakao_browser_guide" },
    { id: "k-intent", sessionId: "app-a", name: "auth_kakao_chrome_open" },
    { id: "k-resume", sessionId: "outside-b", name: "auth_kakao_resume" },
    { id: "k-start", sessionId: "outside-b", name: "auth_kakao_start" },
    { id: "k-talk", sessionId: "outside-b", name: "auth_kakao_talk" },
    { id: "g-start", sessionId: "outside-a2", name: "auth_google_start" },
  ].map(event => ({ ...event, type: "event", path: "/signup" })));
  const rows = (await adConversions(at(89))).filter(row => row.campaign === campaign.utmCampaign);
  const appA = rows.find(r => r.creative === "ugc_box_a" && r.placement === "틱톡")!;
  assert.deepEqual(appA?.steps, { auth_kakao_browser_guide: 1, auth_kakao_chrome_open: 1 });
  assert.deepEqual([appA.kakaoStart, appA.browserGuide, appA.signups], [0, 0, 0]);
  const switched = rows.filter(r => r.placement === "브라우저 전환 링크");
  const a = switched.find(r => r.creative === "ugc_box_a")!;
  const b = switched.find(r => r.creative === "ugc_box_b")!;
  assert.deepEqual([a.sessions, a.signups, a.googleStart, a.kakaoStart, a.steps], [2, 1, 1, 0, {}]);
  assert.deepEqual([b.sessions, b.signups, b.googleStart, b.kakaoStart], [1, 1, 0, 1]);
  assert.deepEqual(b.steps, { auth_kakao_resume: 1, auth_kakao_talk: 1 });
  assert.equal(rows.reduce((n, r) => n + r.signups, 0), 2);
  assert.equal(JSON.stringify(rows).includes("private"), false);
});

test("광고 주소로 들어온 수집기도 첫 화면 조작만 남겼으면 방문에서 뺀다", async () => {
  const linux = { os: "Linux", browser: "Chrome", country: "US", landingPath: "/tags/example", utmCampaign: "scope" };
  await visit("ad-crawler", 90, { ...linux, events: 1 });
  await visit("ad-reader", 90, { ...linux, events: 2 });
  await db.insert(analyticsEvents).values([
    ...["ad-crawler", "ad-reader"].map(id => ({ id: "touch-" + id, sessionId: id, type: "event", path: "/tags/example", name: "reader_interaction" })),
    { id: "ad-reader-click", sessionId: "ad-reader", type: "click", path: "/tags/example" },
  ]);
  const rows = (await adConversions(at(0))).filter(r => r.campaign === "scope");
  assert.deepEqual(rows.map(r => [r.sessions, r.browsers]), [[1, 1]]);
});
