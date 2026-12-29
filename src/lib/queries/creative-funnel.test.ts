import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { registerHooks } from "node:module";
import { after, before, beforeEach, test } from "node:test";
import { pathToFileURL } from "node:url";
import { eq } from "drizzle-orm";
import { migrate } from "drizzle-orm/pglite/migrator";
import { db, closeDb, getDb } from "@/db";
import { account, adCostSyncs, adDailyCosts, adGuestTrials, adminActions, analyticsEvents, analyticsSessions, characters, chatRooms, guestChats, messages, orders, user } from "@/db/schema";
import { AD_WORK, AD_START } from "@/lib/guest/scenes";
import { CREATIVES, type Creative } from "@/lib/ads/creatives";
import { efficiency, funnelSteps, rate } from "@/lib/ads/metrics";
import { measureGuestReply, measureTransfer } from "@/lib/analytics/guest-trials";
import { readerFunnel } from "./reader-funnel";

let admin = true;
export async function connection() {}
export const canSeeAdult = () => false;
export function revalidatePath() {}
export async function getCurrentUser() { return { id: "admin", role: admin ? "admin" : "user" }; }
let details: typeof import("@/app/api/admin/analytics/ads/route").GET;
let creativeFunnel: typeof import("./creative-funnel").creativeFunnel;
let adConversions: typeof import("./ad-conversions").adConversions;
let importAdReport: typeof import("@/app/(main)/admin/analytics/ads/actions").importAdReport;
let manageGoogleScript: typeof import("@/app/(main)/admin/analytics/ads/actions").manageGoogleScript;
let saveAdCosts: typeof import("@/app/(main)/admin/analytics/ads/actions").saveAdCosts;
let store: typeof import("@/lib/guest/store");
const ago = (seconds: number) => new Date(Date.now() - seconds * 1000);
const day = new Date(Date.now() + 9 * 3600_000).toISOString().slice(0, 10);
const a = "chae_reel_a", b = "chae_reel_b";
const timestamp = ago(110);
const report = async (key: Creative = a) => (await creativeFunnel(ago(300), "2020-01-01", day)).find(r => r.creative === key)!;

before(async () => {
  delete process.env.DATABASE_URL;
  process.env.PGLITE_DIR = "memory://";
  const hooks = registerHooks({
    resolve(id, context, next) {
      if (["next/navigation", "next/server", "next/cache", "@/lib/session"].includes(id))
        return { shortCircuit: true, url: pathToFileURL(__filename).href };
      return next(id, context);
    },
  });
  try {
    ({ GET: details } = await import("@/app/api/admin/analytics/ads/route"));
    ({ creativeFunnel } = await import("./creative-funnel"));
    ({ adConversions } = await import("./ad-conversions"));
    ({ saveAdCosts, importAdReport, manageGoogleScript } = await import("@/app/(main)/admin/analytics/ads/actions"));
    store = await import("@/lib/guest/store");
  } finally { hooks.deregister(); }
  await migrate(getDb() as Parameters<typeof migrate>[0], { migrationsFolder: "./drizzle" });
});
beforeEach(async () => {
  admin = true;
  for (const table of [adminActions, adCostSyncs, adDailyCosts, analyticsSessions, guestChats, messages, chatRooms, characters, orders, account, user]) await db.delete(table);
  await db.insert(user).values(["admin","new","old","creator"].map(id => ({
    id, email: id + "@example.invalid", name: id, role: id === "admin" ? "admin" : "user", createdAt: id === "new" ? ago(60) : ago(500),
  })));
  await db.insert(characters).values({
    id: AD_WORK, creatorId: "creator", name: "채성현", status: "published", visibility: "public", reviewStatus: "approved",
    scenarios: [{ id: AD_START, title: "첫 장면", firstMessage: "안녕", situation: "", date: "", location: "", playGuide: "", replySuggestions: [] }],
  });
});
after(closeDb);

async function visit(id: string, key: Creative, patch: Partial<typeof analyticsSessions.$inferInsert> = {}) {
  const def = CREATIVES[key];
  await db.insert(analyticsSessions).values({
    id, utmSource: def.source, utmCampaign: def.campaign, utmMedium: "paid_social", utmContent: key, consent: true,
    visitorId: id, landingPath: "/character/" + AD_WORK, startedAt: timestamp, ...patch,
  });
}
async function pay(patch: Partial<typeof orders.$inferInsert> = {}) {
  await db.insert(orders).values({
    id: randomUUID(), userId: "new", kind: "charge", productId: "p", orderName: "충전", status: "paid",
    paidAt: ago(10), amount: 10000, provider: "firstpay", ...patch,
  });
}

test("가입한 광고만 전환, 뒤에 누른 소재에만 실결제 귀속, 순충전액과 신규 첫 결제 분리", async () => {
  await visit("one", a, { userId: "new" });
  await visit("two", a, { visitorId: "one", userId: "new", startedAt: ago(90) });
  await visit("three", b, { userId: "new", startedAt: ago(25) });
  await visit("existing", b, { userId: "old" });
  await visit("optout", b, { consent: false });
  await visit("staff", b, { userId: "admin" });
  await visit("unknown", b, { utmCampaign: "another" });
  await pay({ paidAt: ago(35), refundedAmount: 1000 });
  await pay({ userId: "old" });
  await pay();
  for (const bad of [{ refundedAmount: 10000 }, { auto: true }, { kind: "pass" }, { status: "failed" }, { provider: "toss_test" }]) await pay(bad);
  const x = await report(), y = await report(b);
  assert.deepEqual([x.visitors, x.signups, x.firstPayers, x.payers, x.revenue], [1,1,1,1,9000]);
  assert.deepEqual([y.visitors, y.signups, y.firstPayers, y.payers, y.revenue], [2,0,0,2,20000]);
  assert.equal(x.converted, 0);
  assert.equal((await report("return_dialogue")).visitors, 0);
});

test("유튜브 릴스 A의 첫 체험은 같은 광고의 원본 방문에 잘못 연결하지 않는다", async () => {
  await visit("original", "return_dialogue");
  await visit("reel", "return_dialogue", { utmTerm: "meta_reel_a" });
  const row = await store.createGuest("reel", AD_WORK, "box");
  const hold = await store.reserveTurn("reel", row, 0);
  const view = (await store.finishTurn(row.id, hold.pending!, { text: "질문", answer: "답변", model: "mock" }))!;
  for (const id of ["original", "reel"]) await measureGuestReply(view, { session: id, visitor: id });
  assert.deepEqual((await db.select().from(adGuestTrials)).map(t => t.sessionId), ["reel"]);
});

test("커뮤니티 글의 체험은 독자 전환에 따로 남고 가입·결제까지 광고 보고서에 섞이지 않는다", async () => {
  await visit("ad", a);
  await visit("community", a, { utmSource: "dc_yeo", utmMedium: "", utmCampaign: "", utmContent: "" });
  await visit("other", a, { utmSource: "dc_other", utmMedium: "", utmCampaign: "", utmContent: "" });
  const row = await store.createGuest("secret", AD_WORK, "wish");
  const hold = await store.reserveTurn("secret", { id: row.id, work: AD_WORK, scene: "wish" }, 0);
  const view = (await store.finishTurn(row.id, hold.pending!, { text: "질문", answer: "답변", model: "mock" }))!;
  // 다른 유입의 방문 번호나 등록하지 않은 값으로는 연결하지 않는다.
  for (const id of ["ad", "other"]) await measureGuestReply(view, { session: id, visitor: id });
  assert.equal((await db.select().from(adGuestTrials)).length, 0);
  await measureGuestReply(view, { session: "community", visitor: "community" });
  assert.deepEqual((await db.select().from(adGuestTrials)).map(t => t.sessionId), ["community"]);
  await db.update(adGuestTrials).set({ firstAt: ago(100) });
  const result = await store.enterTrialRoom("new", { id: row.id, verifiedCode: true });
  assert.ok("roomId" in result);
  await measureTransfer(row.id, result.roomId, "new");
  await pay();
  const x = await report();
  assert.deepEqual([x.visitors, x.started, x.joined, x.signups, x.payers, x.revenue], [1,0,0,0,0,0]);
  assert.ok(!JSON.stringify(await adConversions(ago(300))).includes("dc_yeo"));
  const { entries, cohorts } = await readerFunnel(ago(300), new Date(Date.now() + 1000));
  const label = "dc_yeo · 커뮤니티";
  assert.equal(entries.find(e => e.label === label)?.browsers, 1);
  assert.equal(entries.find(e => e.label === "미분류 유입")?.browsers, 1);
  const joined = cohorts.find(c => c.label === label)!;
  assert.deepEqual([joined.members, joined.transfer, joined.buyers, joined.net], [1,1,1,10000]);
});

test("방문과 쿠키 소유권을 검증하고 첫 답변부터 5회, 외부 가입, 이관 후 추가 발화, 첫 결제까지 순서대로 센다", async () => {
  await visit("original", a);
  await visit("switched", a, { userId: "new", landingPath: "/signup", utmTerm: "browser_switch", startedAt: ago(70) });
  const row = await store.createGuest("secret", AD_WORK, "box");
  for (let i = 0; i < 5; i++) {
    const hold = await store.reserveTurn("secret", { id: row.id, work: AD_WORK, scene: "box" }, i);
    const view = (await store.finishTurn(row.id, hold.pending!, { text: "질문", answer: "답변", model: "mock" }))!;
    if (i === 0) {
      await measureGuestReply(view, { session: "original", visitor: "wrong" });
      assert.equal((await report()).started, 0);
    }
    await measureGuestReply(view, { session: "original", visitor: "original" });
    assert.equal((await report()).completed, i === 4 ? 1 : 0);
  }
  await db.update(adGuestTrials).set({ firstAt: ago(100), completedAt: ago(80) });
  const result = await store.enterTrialRoom("new", { id: row.id, verifiedCode: true });
  assert.ok("roomId" in result);
  await measureTransfer(row.id, result.roomId, "old");
  assert.equal((await report()).joined, 0);
  await measureTransfer(row.id, result.roomId, "new");
  await db.delete(guestChats);
  const before = await report();
  assert.deepEqual([before.visitors, before.started, before.completed, before.joined, before.resumed], [1,1,1,1,0]);
  const later = new Date(Date.now() + 25);
  await db.insert(messages).values({ id: "extra", role: "user", roomId: result.roomId, content: "이어가기", createdAt: later });
  await pay({ paidAt: new Date(later.getTime() + 1000) });
  const final = await report();
  assert.deepEqual([final.converted, final.firstPayers, final.revenue], [1,1,10000]);
  assert.deepEqual(funnelSteps(final).slice(1).map(item => item.count), [1,1,1,1,1]);
  assert.ok(!JSON.stringify(final).includes("이어가기"));
});

test("광고 작품에서 시작해 다른 작품에서 5회를 채우고 가입해도 원래 소재의 완료와 가입으로 센다", async () => {
  await visit("ad", a);
  const scene = { id: "s", title: "첫 만남", firstMessage: "안녕", situation: "", date: "", location: "", playGuide: "", replySuggestions: [] };
  const [other] = await db.insert(characters).values({ creatorId: "creator", name: "다른 작품", status: "published", visibility: "public", reviewStatus: "approved", scenarios: [scene] }).returning();
  const reply = async (work: string, name: string, index: number) => {
    const row = await store.createGuest("secret", work, name);
    const hold = await store.reserveTurn("secret", { id: row.id, work, scene: name }, index);
    const view = (await store.finishTurn(row.id, hold.pending!, { text: "질문", answer: "답변", model: "mock" }))!;
    await measureGuestReply(view, { session: "ad", visitor: "ad" });
    return view;
  };
  await reply(other.id, "s", 0);
  assert.equal((await report()).started, 0, "광고하지 않는 작품의 답변은 소재의 시작으로 세지 않는다");
  await reply(AD_WORK, "box", 0);
  for (let i = 1; i < 3; i++) await reply(other.id, "s", i);
  assert.deepEqual([(await report()).started, (await report()).completed], [1, 0]);
  const last = await reply(other.id, "s", 3);
  assert.equal(last.left, 0);
  assert.equal((await report()).completed, 1);
  await db.update(adGuestTrials).set({ firstAt: ago(100), completedAt: ago(80) });
  const result = await store.enterTrialRoom("new", { id: last.id, verifiedCode: true });
  assert.ok("roomId" in result);
  await measureTransfer(last.id, result.roomId, "new");
  assert.equal((await report()).joined, 0);
  for (const moved of await store.moveOtherTrials("new", { id: last.id })) await measureTransfer(moved.id, moved.roomId, "new");
  assert.equal((await report()).joined, 1);
});

test("조기 가입을 포함하고 기존 회원과 방문 24시간을 넘긴 결제는 제외한다", async () => {
  for (const id of ["new","old"]) {
    await visit(id, a, { userId: id });
    await db.insert(adGuestTrials).values({ sessionId: id, firstAt: ago(90), completedAt: id === "new" ? null : ago(70), userId: id });
  }
  await pay({ paidAt: new Date(timestamp.getTime() + 86_400_000) });
  const r = await report();
  assert.deepEqual([r.started,r.completed,r.joined,r.earlyJoined,r.signups,r.revenue], [2,1,1,1,1,0]);
  const fifth = funnelSteps(r)[2];
  assert.deepEqual([fifth.conversion, fifth.loss], ["50.0%", "50.0%"]);
  assert.equal(rate(0,0), "—");
});

for (const turns of [1, 5]) {
  for (const path of ["direct", "/login", "/signup", "switched"]) {
    test(`체험 ${turns}회 · ${path} · 가입과 첫 충전은 원래 소재로 한 번만 연결한다`, async () => {
      const direct = path === "direct";
      const switched = path === "switched";
      await visit("origin", a, { userId: direct ? "new" : null, utmTerm: "feed" });
      if (!direct) await visit("auth", a, {
        visitorId: switched ? "outside" : "origin", userId: "new", startedAt: ago(70),
        landingPath: switched ? "/signup" : path, utmTerm: switched ? "browser_switch" : "feed",
      });
      const roomId = randomUUID();
      const importedThrough = ago(54);
      await db.insert(chatRooms).values({
        id: roomId, userId: "new", characterId: AD_WORK, adScene: "box", guestTurns: turns, createdAt: ago(55),
      });
      await db.insert(adGuestTrials).values({
        sessionId: "origin", firstAt: ago(100), completedAt: turns === 5 ? ago(80) : null,
        userId: "new", roomId, importedThrough,
      });
      await db.insert(messages).values({ id: "copy", role: "user", roomId, content: "복사", createdAt: importedThrough });
      await pay({ amount: 1000, paidAt: ago(30) });
      const r = await report();
      assert.deepEqual([r.entries, r.started, r.completed, r.joined, r.earlyJoined], [1,1,+(turns === 5),1,+(turns === 1)]);
      assert.deepEqual([r.resumed, r.converted, r.paidAfterResume], [0,1,0]);
      assert.deepEqual([r.signups, r.firstPayers, r.firstCharges, r.payers, r.revenue], [1,1,1,1,1000]);
      const steps = funnelSteps(r);
      assert.deepEqual(steps.slice(3).map(s => [s.basis, s.conversion, s.loss]), [
        ["첫 답변", "100.0%", "0.0%"], ["신규 가입", "0.0%", "100.0%"], ["신규 가입", "100.0%", "0.0%"],
      ]);
      await db.insert(messages).values({ id: "fresh", role: "user", roomId, content: "새 전송", createdAt: ago(20) });
      const after = await report();
      assert.deepEqual([after.resumed, after.converted, after.paidAfterResume], [1,1,0]);
      const campaigns = await adConversions(ago(300));
      const landing = campaigns.find(row => row.landing === "/character/" + AD_WORK)!;
      assert.deepEqual([landing.signups, landing.payers, landing.amount], [1,1,1000]);
      assert.equal(campaigns.reduce((n, row) => n + row.signups, 0), 1);
      assert.equal(campaigns.reduce((n, row) => n + row.amount, 0), 1000);
    });
  }
}

test("같은 소재의 재방문은 중복 없이 연결하고, 나중에 누른 다른 소재의 주문은 분리한다", async () => {
  await visit("origin", a);
  await db.insert(adGuestTrials).values({ sessionId: "origin", userId: "new", firstAt: ago(100) });
  await visit("reopened", a, { userId: "new", visitorId: "origin", startedAt: ago(80) });
  await visit("again", a, { userId: "new", visitorId: "origin", startedAt: ago(50) });
  await pay({ refundedAmount: 4000 });
  const same = await report();
  assert.deepEqual([same.signups, same.joined, same.firstPayers, same.converted, same.revenue], [1,1,1,1,6000]);
  await visit("different", b, { userId: "new", startedAt: ago(40) });
  await visit("followup", a, { userId: "new", startedAt: ago(25), landingPath: "/login" });
  const first = await report(), second = await report(b);
  assert.deepEqual([first.signups, first.joined, first.firstPayers, first.converted, first.revenue], [1,1,0,0,0]);
  assert.deepEqual([second.signups, second.firstPayers, second.firstCharges, second.revenue], [0,0,1,6000]);
});

test("인증 링크만 남은 같은 기기의 다른 계정에 체험을 붙이지 않는다", async () => {
  await visit("shared", a);
  await db.insert(adGuestTrials).values({ sessionId: "shared", userId: "old", firstAt: ago(100) });
  await visit("login", a, { userId: "new", visitorId: "shared", landingPath: "/login", startedAt: ago(70) });
  await pay();
  const r = await report();
  assert.deepEqual([r.started, r.joined, r.signups, r.firstPayers, r.firstCharges, r.revenue], [1,0,0,0,0,0]);
});

test("세션에 다른 계정이 연결됐다면 체험 이관으로 신규 회원의 구매를 가져오지 않는다", async () => {
  await visit("mismatch", a, { userId: "old" });
  await db.insert(adGuestTrials).values({
    sessionId: "mismatch", userId: "new", firstAt: ago(90), importedThrough: ago(55),
  });
  await pay();
  const r = await report();
  assert.deepEqual([r.started, r.joined, r.signups, r.payers, r.revenue], [1,0,0,0,0]);
});

test("이전 첫 주문은 기간 밖이어도 유지하고 시험·자동·전액 환불 주문은 건너뛴다", async () => {
  await visit("real", a, { userId: "new" });
  await visit("older", a, { userId: "old" });
  await pay({ userId: "old", paidAt: ago(350) });
  await pay({ userId: "old", amount: 2000 });
  await pay({ paidAt: ago(45), provider: "firstpay_test" });
  await pay({ paidAt: ago(43), refundedAmount: 10000 });
  await pay({ paidAt: ago(42), auto: true });
  await pay({ amount: 1000, provider: "apple" });
  const r = await report();
  assert.deepEqual([r.signups, r.firstPayers, r.firstCharges, r.payers, r.revenue], [1,1,1,2,3000]);
});

test("관리자만 일별 비용을 수정하며 충돌·잘못된 금액·날짜를 거부하고 변경 이력을 남긴다", async () => {
  const change = (amount: number | null, previous: number | null = null, creative = a as string) => ({ creative, amount, previous });
  const save = (...updates: ReturnType<typeof change>[]) => saveAdCosts({ day, updates });
  admin = false;
  assert.equal((await save(change(1000))).ok, false);
  admin = true;
  for (const invalid of [change(-1), change(1.5), change(2,null,"unknown")]) assert.equal((await save(invalid)).ok, false);
  assert.equal((await saveAdCosts({ day: "2099-02-01", updates:[change(1)] })).ok, false);
  assert.ok((await save(change(5000))).ok);
  assert.equal((await save(change(7000),change(123,null,b))).ok, false);
  assert.equal((await report(b)).costs[day], undefined);
  assert.ok((await save(change(10000,5000))).ok);
  const r = { ...await report(), visitDays: [day], revenue: 15500, signups: 4, firstPayers: 2 };
  assert.equal(r.costs[day], 10000);
  const m = efficiency(r);
  assert.deepEqual([m.spend,m.roas,m.signupCost,m.payerCost],[10000,"155.0%",2500,5000]);
  assert.equal(efficiency({ ...r, visitDays:[day, "2026-12-01"] }).roas, "—");
  assert.ok((await save(change(0,10000))).ok);
  assert.equal(efficiency(await report()).roas, "—");
  assert.ok((await save(change(null,0))).ok);
  assert.equal((await db.select().from(adDailyCosts)).length, 0);
  assert.equal((await db.select().from(adminActions).where(eq(adminActions.targetType,"ad_cost"))).length, 4);
});

test("도입 전 이벤트는 같은 방문에서 순서대로 일어난 경우만 보완하고 외부 인증 유입은 중복 집계하지 않는다", async () => {
  await visit("watch", "return_dialogue", { userId: "new" });
  await visit("other", "return_dialogue");
  await visit("browser", "return_dialogue", { userId: "new", landingPath: "/signup", utmTerm: "browser_switch" });
  for (const [sessionId, name, seconds] of [
    ["watch","guest_first_reply",100], ["watch","guest_first_reply",98], ["watch","guest_signup_prompt",75],
    ["other","guest_signup_prompt",90], ["other","guest_first_reply",85],
  ] as const) {
    await db.insert(analyticsEvents).values({ id: randomUUID(), sessionId, type: "event", name, path: "/character/" + AD_WORK, createdAt: ago(seconds) });
  }
  const r = await report("return_dialogue");
  assert.deepEqual([r.visitors, r.started, r.completed, r.joined, r.resumed], [2,2,1,1,0]);
});

test("수집 재실행과 지연 응답에서 최신 값만 사용하고 보정 해제 시 원본으로 복귀한다", async () => {
  const { saveReport, syncStates } = await import("@/lib/ads/spend-store");
  const input = day + ",chae_reel_a,1234";
  admin = false;
  assert.equal((await importAdReport("meta", input)).ok, false);
  admin = true;
  for (const invalid of [input + "\n" + input, input + ",1", day + ",ugc_box_a,100", day + ",chae_reel_a,"])
    assert.equal((await importAdReport("meta", invalid)).ok, false);
  await db.insert(adDailyCosts).values({ creative: a, day, amount: 900 });
  for (let i = 0; i < 2; i++) assert.ok((await importAdReport("meta", input)).ok);
  assert.equal((await report()).costs[day], 1234);
  assert.equal((await db.select().from(adDailyCosts)).length, 1);
  const update = (amount: number | null, previous: number) => saveAdCosts({ day, updates: [{ creative: a, previous, amount }] });
  assert.ok((await update(2000, 1234)).ok);
  const batch: { rows: import("@/lib/ads/spend").Spend[] } = { rows: [{ creative: a, day, amount: 3000 }] };
  const now = new Date();
  assert.equal(await saveReport("meta", "api", batch, now), 1);
  assert.equal(await saveReport("meta", "api", { rows: [{ creative: a, day, amount: 1 }] }, ago(1)), 0);
  assert.equal((await report()).costs[day], 2000);
  assert.equal((await report()).originals[day], 3000);
  assert.ok((await update(null, 2000)).ok);
  const r = await report();
  assert.equal(r.costs[day], 3000);
  assert.equal(efficiency({ ...r, revenue: 6000 }).roas, "200.0%");
  await saveReport("meta", "api", { issue: "auth" });
  assert.equal((await report()).costs[day], 3000);
  const m = (await syncStates()).find(s => s.channel === "meta")!;
  assert.equal(m.issue, "auth");
  assert.equal(m.last, now.toISOString());
});

test("유튜브 전송 키는 관리자만 발급하고 다른 소재, 재발급 전 키, 폐기한 키는 거부한다", async () => {
  const { POST } = await import("@/app/api/ads/google-spend/route");
  const { syncStates } = await import("@/lib/ads/spend-store");
  process.env.AD_SPEND_ACCOUNTS = JSON.stringify({ youtube: "1231231234", meta: "12345", tiktok: "12345", tiktokAds: {} });
  admin = false;
  assert.equal((await manageGoogleScript("issue")).ok, false);
  admin = true;
  const issue = async () => {
    const res = await manageGoogleScript("issue");
    assert.ok(res.ok);
    return res.data.match(/Bearer ([\da-f]{64})/)![1];
  };
  const key = await issue();
  const send = (secret: string, creative = "return_dialogue") => POST(new Request("https://example.invalid", { method: "POST",
    headers: { authorization: "Bearer " + secret }, body: JSON.stringify({ at: Date.now(), rows: [{ day, amount: 1200, creative }] }),
  }));
  assert.ok(!JSON.stringify(await syncStates()).includes("scriptKey"));
  assert.ok(!JSON.stringify(await db.select().from(adCostSyncs)).includes(key));
  assert.ok(!JSON.stringify(await db.select().from(adminActions)).includes(key));
  assert.equal((await send(key, a)).status, 400);
  assert.equal((await send(key)).status, 200);
  assert.equal((await report("return_dialogue")).costs[day], 1200);
  const next = await issue();
  assert.equal((await send(key)).status, 401);
  assert.ok((await manageGoogleScript("revoke")).ok);
  assert.equal((await send(next)).status, 401);
});

test("광고 상세는 관리자와 날짜·종류를 확인하고 집계만 캐시 없이 응답한다", async () => {
  const read = (section: string, from = day) => details(new Request(`https://example.invalid/api/admin/analytics/ads?from=${from}&section=${section}`));
  admin = false;
  assert.equal((await read("campaigns")).status, 403);
  assert.equal((await read("creatives")).status, 403);
  admin = true;
  assert.equal((await read("other")).status, 400);
  assert.equal((await read("campaigns", "2026-02-31")).status, 400);
  assert.equal((await read("creatives", "2999-01-01")).status, 400);
  const response = await read("creatives");
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("Cache-Control"), "private, no-store");
  const rows = await response.json();
  assert.equal(rows.length, Object.keys(CREATIVES).length);
  assert.ok(!("costs" in rows[0]));
  assert.equal((await read("campaigns")).status, 200);
});
