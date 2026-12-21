import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { eq, sql } from "drizzle-orm";
import { migrate } from "drizzle-orm/pglite/migrator";
import { POST } from "@/app/api/collect/route";
import { closeDb, db, getDb } from "@/db";
import { auth } from "@/lib/auth";
import { analyticsEvents, analyticsSessions, user } from "@/db/schema";
import { collect } from "./collect";

delete process.env.DATABASE_URL;
process.env.PGLITE_DIR = "memory://";
before(() => migrate(getDb() as Parameters<typeof migrate>[0], { migrationsFolder: "./drizzle" }));
after(closeDb);

function request(body: object, origin = "https://test.invalid") {
  return new Request("https://test.invalid/api/collect", {
    method: "POST", headers: { origin, "user-agent": "Mozilla/5.0 Chrome/142.0 Safari/537.36" },
    body: JSON.stringify(body),
  });
}
const pv = { k: "pv", p: "/tags", i: "pageview01", ts: Date.now() };
const event = { k: "ev", n: "open_card", p: "/tags", i: "namedevent", ts: Date.now(), pr: { order: 2 } };
const batch = { s: "session001", c: 1, v: "visitor001", m: { u: { utm_source: "test" } }, e: [pv, event] };

test("다른 출처·세션 가로채기를 거부하고 방문, 이벤트, 유입과 체류 최댓값을 유지한다", async () => {
  assert.equal((await POST(request(batch, "https://other.invalid"))).status, 403);
  assert.equal((await POST(request(batch))).status, 204);
  const end = { k: "end", i: pv.i, d: 30, sd: 20 };
  const leave = { ...batch, e: [end, { ...end, d: 10, sd: 50 }, { ...end, i: event.i }] };
  assert.equal((await POST(request({ ...leave, v: "visitor002" }))).status, 409);
  assert.equal((await POST(request(leave))).status, 204);
  assert.equal((await POST(request({ ...batch, e: [end] }))).status, 204);
  const [session] = await db.select().from(analyticsSessions);
  assert.deepEqual([session.visitorId, session.pageviews, session.events, session.utmSource], ["visitor001", 1, 1, "test"]);
  const rows = await db.select().from(analyticsEvents).orderBy(analyticsEvents.id);
  assert.deepEqual(rows.map(r => [r.type, r.durationMs, r.scrollDepth]), [["event", null, null], ["pageview", 30, 50]]);
  assert.deepEqual(rows[0].props, { order: 2 });
});

test("방문 분석을 끄면 조회와 체류만 저장한다", async () => {
  const s = "session002";
  const body = { ...batch, s, c: 0, e: [{ ...pv, i: "pageview02" }, { ...event, i: "hidden002" }, { k: "end", i: "pageview02", d: 7, sd: 8 }] };
  assert.equal((await POST(request(body))).status, 204);
  const [row] = await db.select().from(analyticsSessions).where(eq(analyticsSessions.id, s));
  assert.deepEqual([row.visitorId, row.userId, row.consent, row.events], [null, null, false, 0]);
  const rows = await db.select().from(analyticsEvents).where(eq(analyticsEvents.sessionId, s));
  assert.deepEqual(rows.map(r => [r.type, r.durationMs]), [["pageview", 7]]);
});

test("이벤트 기록 실패 시 세션 집계도 남지 않고 다음 묶음이 한 번만 반영된다", async () => {
  const s = "session003";
  const body = { ...batch, s, e: [{ ...pv, i: "pageview03" }] };
  await db.execute(sql`alter table analytics_events add constraint fail_batch check (id <> 'pageview03')`);
  try {
    await assert.rejects(collect(request(body), JSON.stringify(body)));
  } finally {
    await db.execute(sql`alter table analytics_events drop constraint fail_batch`);
  }
  const sessions = () => db.select().from(analyticsSessions).where(eq(analyticsSessions.id, s));
  assert.equal((await sessions()).length, 0);
  assert.equal((await POST(request(body))).status, 204);
  assert.equal((await sessions())[0].pageviews, 1);
});

test("멈춘 본문은 취소하고, 크기 초과·잘못된 JSON은 저장 전에 거절한다", async t => {
  assert.equal((await POST(request({ x: "a".repeat(60_000) }))).status, 413);
  assert.equal((await POST(new Request("https://test.invalid/api/collect", { method: "POST", body: "{" }))).status, 400);
  t.mock.timers.enable({ apis: ["setTimeout"] });
  let cancelled = false;
  const body = new ReadableStream({ cancel() { cancelled = true; } });
  const stalled = POST(new Request("https://test.invalid/api/collect", {
    method: "POST", body, duplex: "half",
  } as RequestInit));
  t.mock.timers.tick(10_000);
  assert.equal((await stalled).status, 408);
  assert.ok(cancelled);
});

test("회사 IP의 비로그인·분석 끔 접속은 저장하지 않고, 비슷한 주소는 허용한다", async (t) => {
  t.mock.property(process, "env", { ...process.env, ANALYTICS_INTERNAL_IPS: "203.0.113.1, 203.0.113.2" });
  for (const c of [0, 1]) {
    const body = { ...batch, c, s: "office0001", e: [{ ...pv, i: "officepage" }] };
    const req = request(body);
    req.headers.set("x-forwarded-for", "203.0.113.2, 192.0.2.1");
    assert.deepEqual(await collect(req, JSON.stringify(body)), { status: 204, stored: 0 });
  }
  assert.equal((await db.select().from(analyticsSessions).where(eq(analyticsSessions.id, "office0001"))).length, 0);
  const body = { ...batch, s: "outside001", e: [{ ...pv, i: "outsidepage" }] };
  const req = request(body);
  req.headers.set("x-forwarded-for", "203.0.113.20");
  assert.equal((await collect(req, JSON.stringify(body))).stored, 1);
});

test("공용 기기에서 다음 로그인 계정으로 직전 세션의 유입과 행동을 넘기지 않는다", async t => {
  const s = "separate_session";
  const first = "first_reader";
  const other = "other_reader";
  await db.insert(user).values([first, other].map(id => ({ id, name: id, email: id + "@example.test" })));
  let owner = first;
  t.mock.method(auth.api, "getSession", async () => ({ user: { id: owner, role: "user" } }));
  const post = (i: string) => POST(request({ ...batch, s, e: [{ ...event, i, n: "room_offer_visible" }] }));
  assert.equal((await post("first_browser")).status, 204);
  owner = other;
  assert.equal((await post("other_browser")).status, 409);
  const [saved] = await db.select().from(analyticsSessions).where(eq(analyticsSessions.id,s));
  assert.equal(saved.userId, first);
  assert.equal(saved.events, 1);
});
