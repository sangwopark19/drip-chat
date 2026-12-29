import { strict as assert } from "node:assert";
import { after, before, test } from "node:test";
import { migrate } from "drizzle-orm/pglite/migrator";
import { closeDb, db, getDb } from "@/db";
import { adDailyCosts, adGuestTrials, analyticsSessions, betaCreatorRecipients, user } from "@/db/schema";
import { CREATIVES } from "@/lib/ads/creatives";
import { AD_WORK } from "@/lib/guest/scenes";
import { kstDay, shiftDay } from "@/lib/points";
import { acquisitionReport, adAcquisition, memberReport } from "./ad-acquisition";

delete process.env.DATABASE_URL;
process.env.PGLITE_DIR = "memory://";
before(() => migrate(getDb() as Parameters<typeof migrate>[0], { migrationsFolder: "./drizzle" }));
after(closeDb);

const today = shiftDay(kstDay(), -1), yesterday = shiftDay(today, -1);
const cost = (day: string, creative: string, amount: number, fixed = false) => ({ day, creative, amount, fixed });
const yt = "return_dialogue", a = "chae_reel_a", b = "chae_reel_b";

test("두 소재, 방문 없는 집행일과 보정값을 합산하고 가입당 비용은 기간 총액에서 한 번만 계산한다", () => {
  const report = acquisitionReport([
    { day: yesterday, creative: a, signups: 3, auth: 1 },
    { day: today, creative: yt, signups: 1, auth: 0 },
  ], [
    cost(today, yt, 7), cost(today, a, 4), cost(yesterday, yt, 0),
    cost(yesterday, a, 5, true), cost(yesterday, b, 3), cost(yesterday, "ugc_box_a", 200),
  ], null, today);
  assert.equal(report.from, yesterday);
  assert.deepEqual(report.total, { spend: 19, signups: 4, auth: 1, fixed: true, incomplete: false, cpa: 5 });
  assert.equal(report.meta.cpa, 4);
  assert.equal(report.daily[0].meta.cpa, null);
  assert.equal(report.daily[1].youtube.spend, 0);
  assert.equal(report.daily[1].total.cpa, 3);
});

test("미수집과 0원을 구분하고 일부 소재 누락이나 중간 공백이 있으면 합산 단가를 숨긴다", () => {
  const report = acquisitionReport([{ day: today, creative: b, signups: 2, auth: 0 }], [
    cost(today, yt, 0), cost(today, a, 500), cost(shiftDay(today, -2), yt, 200),
  ], null, today);
  assert.equal(report.daily.length, 3);
  assert.equal(report.daily[0].meta.incomplete, true);
  assert.equal(report.daily[0].meta.cpa, null);
  assert.equal(report.daily[1].total.spend, null);
  assert.equal(report.total.spend, 700);
  assert.equal(report.total.cpa, null);
  assert.equal(acquisitionReport([], [], null, today).total.spend, null);
  const empty = memberReport(report, []);
  assert.equal(empty.cpa, null);
  assert.equal(empty.signups, 0);
});

test("계정은 가입일, 광고는 원래 방문일 기준으로 중복 없이 집계하고 베타·심사·관리·시드 계정을 뺀다", async t => {
  t.mock.property(process, "env", { ...process.env, ANALYTICS_INTERNAL_USER_IDS: "test-filter", MOBILE_REVIEW_USER_IDS: '["review"]' });
  const now = new Date(today + "T00:30:00+09:00");
  const original = new Date(yesterday + "T23:55:00+09:00");
  await db.insert(user).values(["before", "direct", "auth", "lost", "admin", "review", "seed", "cohort", "beta", "test-filter"].map(id => ({
    id, name: id, role: id === "admin" ? "admin" : "user", email: id + (id === "seed" ? "@drip.local" : "@example.invalid"),
    foundingCohort: id === "cohort" ? 1 : null,
    createdAt: id === "before" ? new Date(shiftDay(today, -5) + "T04:00:00+09:00") : now,
  })));
  await db.insert(betaCreatorRecipients).values({ emailHash: "test", grantedUserId: "beta" });
  const visit = (id: string, key: typeof yt | typeof a, userId: string | null, startedAt: Date, landingPath = "/signup") => ({
    id, visitorId: id, userId, startedAt, landingPath, consent: true, utmMedium: "paid_social",
    utmSource: CREATIVES[key].source, utmCampaign: CREATIVES[key].campaign, utmContent: key,
  });
  const auth = new Date(today + "T00:15:00+09:00");
  await db.insert(analyticsSessions).values([
    visit("work", yt, null, original, "/character/" + AD_WORK),
    visit("callback", a, "direct", auth), visit("auth", a, "auth", auth),
    visit("creator", yt, "cohort", auth), visit("inactive", yt, "before", auth),
    { ...visit("optout", a, "lost", auth), consent: false },
  ]);
  await db.insert(adGuestTrials).values({ sessionId: "work", userId: "direct", firstAt: original });
  await db.insert(adDailyCosts).values([cost(today, a, 40), cost(today, yt, 20), cost(yesterday, a, 0), cost(yesterday, yt, 100)]);
  // 비용만 있는 틱톡과 등록 소재가 없는 X 유입 모두 두 매체보다 앞서 시작했다.
  const earlyCost = shiftDay(today, -3), earlyVisit = shiftDay(today, -4);
  await db.insert(adDailyCosts).values(cost(earlyCost, "ugc_box_a", 900));
  await db.insert(analyticsSessions).values({
    id: "early-x", visitorId: "x", consent: true, utmMedium: "paid_social", utmSource: "x", utmCampaign: "winter",
    startedAt: new Date(earlyVisit + "T23:10:00+09:00"),
  });
  const { report, costs, detailFrom, editorDays } = await adAcquisition(null, today);
  assert.equal(detailFrom, earlyVisit);
  assert.equal(editorDays.at(-1), earlyVisit);
  assert.ok(costs.some(c => c.day === earlyCost && c.amount === 900));
  assert.equal(report.from, yesterday);
  assert.equal(report.total.spend, 160);
  assert.equal(report.total.signups, 2);
  assert.equal(report.total.cpa, 80);
  assert.equal(report.daily[1].youtube.signups, 1);
  assert.equal(report.daily[0].meta.auth, 1);
  const { report: one, detailFrom: oneFrom, costs: oneCosts, editorDays: oneDays } = await adAcquisition(today, today);
  assert.equal(oneFrom, today);
  assert.deepEqual(oneDays, [today]);
  assert.equal(oneCosts.length, 2);
  assert.equal(one.total.signups, 1);
  const combined = await adAcquisition(null, today, true);
  assert.deepEqual(combined.report, report);
  assert.equal((await adAcquisition(today, today)).members, null);
  const all = combined.members!;
  assert.deepEqual([all.signups, all.linked, all.before, all.during, all.excluded], [5, 2, 1, 4, 1]);
  assert.deepEqual([all.cpa, all.duringCpa, all.filteredCpa], [32, 40, 40]);
  const current = (await adAcquisition(today, today, true)).members!;
  assert.deepEqual([current.signups, current.linked, current.before, current.cpa, current.daily[0].total.cpa], [4, 2, 0, 15, 15]);
});

test("집행이 끝난 후 기록 없는 날은 0원으로 만들지 않고 만료된 이관 기록은 광고 연결 단가만 제한한다", () => {
  const old = shiftDay(today, -185);
  const report = acquisitionReport([{ day: old, creative: yt, signups: 1, auth: 0 }],
    [cost(old, yt, 100), cost(old, a, 100)], null, today);
  assert.equal(report.last, old);
  assert.equal(report.daily[0].total.spend, null);
  assert.equal(report.expired, true);
  assert.equal(report.total.cpa, null);
  assert.equal(memberReport(report, [{ day: old, signups: 2, linked: 1, excluded: 0 }]).cpa, 100);
});
