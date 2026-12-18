import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { pathToFileURL } from "node:url";
import { after, before, test } from "node:test";
import { migrate } from "drizzle-orm/pglite/migrator";
import { closeDb, db, getDb } from "@/db";
import { analyticsEvents, analyticsSessions, session, user } from "@/db/schema";
export async function connection() {}
let reports: typeof import("./analytics");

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
