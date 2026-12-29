import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { pathToFileURL } from "node:url";
import { after, before, test } from "node:test";
import { sql } from "drizzle-orm";
import { migrate } from "drizzle-orm/pglite/migrator";
import { closeDb, db, getDb } from "@/db";
import { analyticsEvents, analyticsSessions, orders, payoutRequests, refundRequests, reports as flags, session, user } from "@/db/schema";
import { analyticsScope } from "@/lib/analytics/audience";
export async function connection() {}
let reports: typeof import("./analytics");
let pending: typeof import("./admin").adminPendingCounts;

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
    reports = await import("./analytics");
    pending = (await import("./admin")).adminPendingCounts;
  } finally {
    hooks.deregister();
  }
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  await migrate(getDb() as any, { migrationsFolder: "./drizzle" });
});
after(closeDb);

test("방문 분석 전 화면에서 사내 계정·연결 브라우저와 무반응 수집기를 뺀다", async (t) => {
  t.mock.property(process, "env", { ...process.env, ANALYTICS_INTERNAL_IPS: "203.0.113.1", ANALYTICS_INTERNAL_USER_IDS: "test" });
  await db.insert(user).values(["admin", "office", "test", "real"].map(id => ({
    id, name: id, email: id + "@example.test", role: id === "admin" ? "admin" : "user",
  })));
  await db.insert(session).values({
    id: "login", userId: "office", token: "token", ipAddress: "203.0.113.1", expiresAt: new Date(Date.now() + 60_000),
  });
  const linux = { os: "Linux", browser: "Chrome", country: "US", landingPath: "/tags/example" };
  const visits = [
    { id: "admin", userId: "admin" }, { id: "before-login", visitorId: "admin" },
    { id: "office", userId: "office" }, { id: "test", userId: "test" },
    { id: "crawler", ...linux },
    { id: "crawler2", ...linux, landingPath: "/", screenWidth: 1920, screenHeight: 1080, timezone: "America/New_York", language: "en-US" },
    { id: "kr", ...linux, country: "KR" }, { id: "active", ...linux, events: 1 },
    { id: "member", ...linux, userId: "real" }, { id: "ordinary", ...linux, landingPath: "/" },
    { id: "mobile", device: "mobile" }, { id: "optout", consent: false, visitorId: null },
  ];
  await db.insert(analyticsSessions).values(visits.map(v => ({ visitorId: v.id, consent: true, pageviews: 1, ...v })));
  await db.insert(analyticsEvents).values(visits.map(v => ({
    id: v.id, sessionId: v.id, type: "pageview", path: "/" + v.id, props: { vw: 390 },
  })));
  await db.insert(analyticsEvents).values(["admin", "active", "office"].map(id => ({
    id: "click-" + id, sessionId: id, type: "click", path: "/" + id, props: { vw: 390, dh: 800, x: 5, y: 50 },
  })));
  const d = await reports.analyticsOverview("7");
  assert.deepEqual([d.totals.sessions, d.totals.visitors, d.totals.pageviews, d.totals.clicks], [6, 5, 6, 1]);
  assert.deepEqual([d.funnel.allSignups, d.funnel.signups], [1, 1]);
  assert.deepEqual(d.devices.map(r => [r.label, r.visitors, r.sessions]), [["desktop", 4, 5], ["mobile", 1, 1]]);
  const list = await reports.analyticsVisitors({ filter: "all", q: "", userId: "", page: 1 });
  assert.deepEqual(list.items.map(v => v.visitorId).sort(), ["active", "kr", "member", "mobile", "ordinary"]);
  assert.equal(await reports.analyticsJourney("admin"), null);
  assert.equal((await reports.analyticsJourney("member"))?.sessions[0].timeline.length, 1);
  assert.equal((await reports.analyticsUserSummary("office")).visitors, 0);
  const heat = await reports.analyticsHeatmap({ period: "7", device: "mobile", path: "" });
  assert.deepEqual([heat.pages.length, heat.path, heat.total, heat.pageviews], [1, "/active", 1, 1]);
});

test("첫 화면 조작만 남긴 수집기는 전 화면에서 빼고, 클릭·이벤트·로그인이 있는 방문은 남긴다", async () => {
  await db.delete(analyticsSessions);
  await db.insert(user).values({ id: "abroad", name: "abroad", email: "abroad@example.test" });
  const linux = { os: "Linux", browser: "Chrome", country: "US", landingPath: "/tags/example", events: 1 };
  const screen = { landingPath: "/", screenWidth: 1920, screenHeight: 1080, timezone: "America/Los_Angeles", language: "en-US" };
  const visits = [
    { id: "wheel", ...linux }, { id: "screen", ...linux, ...screen },
    // 같은 묶음이 두 번 오면 세션의 events만 늘고, 새로고침하면 첫 조작이 한 번 더 남는다.
    { id: "resent", ...linux, events: 2 }, { id: "reload", ...linux, events: 2 },
    { id: "click", ...linux, events: 2 }, { id: "send", ...linux, ...screen, events: 2 },
    { id: "signup", ...linux, events: 2 }, { id: "login", ...linux, userId: "abroad" },
    { id: "korea", ...linux, country: "KR" }, { id: "home", ...linux, landingPath: "/" }, { id: "phone", ...linux, device: "mobile", os: "Android" },
    // 이벤트 보관 기한이 지나 무엇을 했는지 알 수 없는 세션은 수집기로 단정하지 않는다.
    { id: "expired", ...linux },
  ];
  await db.insert(analyticsSessions).values(visits.map(v => ({ visitorId: v.id, consent: true, pageviews: 1, ...v })));
  const row = (sessionId: string, type: string, name = "", n = 0) => ({ id: [sessionId, type, name, n].join("-"), sessionId, type, name, path: "/" + sessionId, props: { vw: 1920 } });
  await db.insert(analyticsEvents).values([
    ...visits.map(v => row(v.id, "pageview")),
    ...visits.filter(v => v.id !== "expired").map(v => row(v.id, "event", "reader_interaction")),
    row("reload", "event", "reader_interaction", 1), row("click", "click"),
    row("send", "event", "guest_first_send"), row("signup", "event", "sign_up"),
  ]);
  const kept = ["click", "expired", "home", "korea", "login", "phone", "send", "signup"];
  const d = await reports.analyticsOverview("7");
  assert.deepEqual([d.totals.sessions, d.totals.visitors, d.totals.pageviews, d.totals.clicks], [8, 8, 8, 1]);
  assert.deepEqual(d.events.find(e => e.name === "reader_interaction"), { name: "reader_interaction", count: 7, sessions: 7 });
  const list = await reports.analyticsVisitors({ filter: "all", q: "", userId: "", page: 1 });
  assert.deepEqual(list.items.map(v => v.visitorId).sort(), kept);
  for (const id of ["wheel", "screen", "resent", "reload"]) assert.equal(await reports.analyticsJourney(id), null, id);
  assert.equal((await reports.analyticsJourney("send"))?.sessions[0].timeline.length, 3);
  assert.equal((await reports.analyticsUserSummary("abroad")).visitors, 1);
  const heat = await reports.analyticsHeatmap({ period: "7", device: "desktop", path: "" });
  assert.deepEqual([heat.path, heat.total, heat.pageviews], ["/click", 1, 1]);
  assert.equal((await reports.analyticsHeatmap({ period: "7", device: "desktop", path: "/wheel" })).pageviews, 0);
});

test("회원 한 명이나 작품 하나를 볼 때 방문 전체를 먼저 만들지 않고 색인으로 찾는다", async () => {
  const plan = (scope: ReturnType<typeof analyticsScope>, where: ReturnType<typeof sql>) => db.transaction(async (tx) => {
    // 표가 작아도 색인을 고를 수 있는지 보려고 전체 읽기를 끈다.
    await tx.execute(sql`set local enable_seqscan = off`);
    const result = await tx.execute(sql`explain with ${scope} select count(*) from report_sessions s where ${where}`) as unknown as { rows: Record<string, string>[] };
    return result.rows.map(r => r["QUERY PLAN"]).join("\n");
  });
  const one = await plan(analyticsScope(), sql`s.user_id = 'real'`);
  assert.doesNotMatch(one, /CTE report_sessions/);
  assert.match(one, /analytics_sessions_user_idx on analytics_sessions s\b/);
  const work = await plan(analyticsScope({ readers: true }), sql`s.started_at >= now() - interval '28 days'
    and (s.landing_path = ${"/character/a"} or (s.landing_path in ('/login','/signup') and s.utm_term = 'x'))`);
  assert.doesNotMatch(work, /CTE report_sessions/);
  assert.match(work, /analytics_sessions_landing_idx/);
  assert.match(await plan(analyticsScope({ repeated: true }), sql`true`), /CTE report_sessions/);
});

test("개요는 이전 방문과 자정을 넘긴 기록을 보존하고 동점 상위 목록을 일정하게 표시한다", async () => {
  await db.delete(analyticsSessions);
  const { since } = reports.periodRange("1");
  const before = new Date(since.getTime() - 1000);
  await db.insert(analyticsSessions).values([
    { id: "prior", visitorId: "repeat", startedAt: before, lastSeenAt: before, consent: true },
    ...Array.from({ length: 16 }, (_, i) => ({
      id: "today" + i, visitorId: i === 0 ? "repeat" : "v" + i, consent: true,
      landingPath: "/sample/" + (100 - i), pageviews: 1,
    })),
  ]);
  await db.insert(analyticsEvents).values({ id: "after", sessionId: "prior", type: "pageview", path: "/after" });
  const data = await reports.analyticsOverview("1");
  assert.equal(data.totals.sessions, 16);
  assert.equal(data.totals.returning, 1);
  assert.equal(data.totals.pageviews, 1);
  assert.equal(data.daily[0].visitors, 1);
  assert.equal(data.landings.length, 15);
  assert.equal(data.landings[0].path, "/sample/100");
  assert.equal(data.landings.at(-1)?.path, "/sample/98");
});

test("관리자 대기 건수는 신고자 수와 대상 수, 정산 합계, 가장 오래된 미처리 환불을 구분한다", async () => {
  const initial = await pending();
  assert.equal(initial.reports, 0);
  assert.equal(initial.refundRequestOldest, null);
  const ids = ["pending-a", "pending-b"];
  await db.insert(user).values(ids.map(id => ({ id, email: id + "@example.test", name: id })));
  await db.insert(flags).values(ids.map(reporterId => ({ reporterId, targetId: "same", targetType: "character", reason: "spam" })));
  await db.insert(payoutRequests).values([{ stars: 100 }, { stars: 300 }, { stars: 400, status: "paid" }]);
  await db.insert(orders).values(ids.map(id => ({ id, kind: "charge", productId: "test", orderName: "test", amount: 1000, provider: "mock" })));
  const oldest = new Date("2026-12-20T19:11:12.123Z");
  const quote = { crowns: 1000, quotedAmount: 900, quotedFee: 100, quotedBonus: 0 };
  await db.insert(refundRequests).values([
    { ...quote, orderId: ids[0], createdAt: oldest },
    { ...quote, orderId: ids[1], createdAt: new Date(0), status: "completed" },
  ]);
  const counts = await pending();
  assert.deepEqual([counts.reports, counts.reportTargets, counts.payouts, counts.payoutStars], [2, 1, 2, 400]);
  assert.equal(counts.refundRequests, 1);
  assert.deepEqual(counts.refundRequestOldest, oldest);
});
