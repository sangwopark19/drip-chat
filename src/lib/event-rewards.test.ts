import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, afterEach, before, beforeEach, describe, test } from "node:test";
import { and, eq } from "drizzle-orm";
import { migrate } from "drizzle-orm/pglite/migrator";
import { closeDb, db, getDb } from "@/db";
import { notifications, pointLots, pointTransactions, user } from "@/db/schema";
import { claimEventReward, eventRewardReport, rewardClaimCount, rewardClaimedAt } from "@/lib/event-rewards";
import { EVENTS, findEvent, kst, listedEvents } from "@/lib/events";
import { getBalance } from "@/lib/points";

/*
 * 이벤트 혜택: 계정당 한 번, 기간, 인원 상한, 개발용 크라운과 끝나는 날, 알림, 목록에 드러나는 때.
 * 메모리 PGlite에 실제 마이그레이션을 적용한다. 실행: pnpm test
 */

process.env.PGLITE_DIR = "memory://";
delete process.env.DATABASE_URL;
delete process.env.RESEND_API_KEY;

const reward = EVENTS.find((e) => e.slug === "christmas")!.reward!;
const during = kst("2026-12-15T10:00:00");

before(async () => {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  await migrate(getDb() as any, { migrationsFolder: "./drizzle" });
});
beforeEach(async () => {
  await db.delete(pointTransactions);
  await db.delete(pointLots);
});
afterEach(() => {
  delete process.env.RESEND_API_KEY;
});
after(() => closeDb());

async function newUser(values: Partial<typeof user.$inferInsert> = {}) {
  const id = randomUUID();
  await db.insert(user).values({ id, name: `작가 ${id.slice(0, 4)}`, email: `${id}@test.local`, emailVerified: true, ...values });
  return id;
}

describe("크리스마스 공모전 제작 크레딧", () => {
  test("고른 부문과 함께 개발용 10,000을 넣고, 1월 10일에 끝나게 하고, 알림을 보낸다", async () => {
    const uid = await newUser();
    assert.equal(await claimEventReward(uid, "christmas", "new", during), "granted");
    assert.equal(await getBalance(uid), 10_000);
    const [lot] = await db.select().from(pointLots).where(eq(pointLots.userId, uid));
    assert.equal(lot.kind, "dev");
    assert.equal(lot.expiresAt?.getTime(), kst("2027-01-10T23:59:59").getTime());
    const [tx] = await db.select().from(pointTransactions).where(eq(pointTransactions.userId, uid));
    assert.equal(tx.type, "event_reward");
    assert.equal(tx.description, "크리스마스 공모전 제작 크레딧 (개발용, 크리스마스 신작)");
    const notes = await db.select().from(notifications).where(and(eq(notifications.userId, uid), eq(notifications.type, "reward")));
    assert.equal(notes.length, 1);
    assert.ok(await rewardClaimedAt(uid, reward));
  });

  test("같은 계정은 한 번만 받는다. 동시에 눌러도 한 번이다", async () => {
    const uid = await newUser();
    const results = await Promise.all([claimEventReward(uid, "christmas", "new", during), claimEventReward(uid, "christmas", "both", during)]);
    assert.deepEqual(results.sort(), ["claimed", "granted"]);
    assert.equal(await claimEventReward(uid, "christmas", "addon", during), "claimed");
    assert.equal(await getBalance(uid), 10_000);
  });

  test("100번째 계정까지 받고 101번째부터 마감이다", async () => {
    for (let i = 0; i < reward.cap; i++) assert.equal(await claimEventReward(await newUser(), "christmas", "addon", during), "granted");
    assert.equal(await rewardClaimCount(reward), reward.cap);
    assert.equal(await claimEventReward(await newUser(), "christmas", "addon", during), "full");
    const [report] = await eventRewardReport(5);
    assert.equal(report.total, reward.cap);
    assert.equal(report.byChoice.find((c) => c.label === "크리스마스 이야기 더하기")?.count, 5);
    assert.equal(report.recent.length, 5);
  });

  test("12월 31일이 지나면 받을 수 없다", async () => {
    const uid = await newUser();
    assert.equal(await claimEventReward(uid, "christmas", "new", kst("2027-01-01T00:00:00")), "closed");
    assert.equal(await claimEventReward(uid, "christmas", "new", kst("2026-12-31T23:59:00")), "granted");
  });

  test("고를 수 없는 항목, 없는 이벤트, 혜택이 없는 이벤트는 받지 않는다", async () => {
    const uid = await newUser();
    assert.equal(await claimEventReward(uid, "christmas", "nope", during), "invalid");
    assert.equal(await claimEventReward(uid, "no-such-event", "new", during), "invalid");
    assert.equal(await claimEventReward(uid, "christmas-gift", "new", kst("2026-12-25T00:00:00")), "invalid");
    assert.equal(await getBalance(uid), 0);
  });

  test("정지, 탈퇴 요청, (메일을 쓰는 환경의) 이메일 미인증 계정은 받지 않는다", async () => {
    const suspended = await newUser({ suspendedUntil: kst("2027-02-01T00:00:00") });
    const leaving = await newUser({ deletionRequestedAt: kst("2026-12-10T00:00:00") });
    const unverified = await newUser({ emailVerified: false });
    assert.equal(await claimEventReward(suspended, "christmas", "new", during), "unavailable");
    assert.equal(await claimEventReward(leaving, "christmas", "new", during), "unavailable");
    process.env.RESEND_API_KEY = "test";
    assert.equal(await claimEventReward(unverified, "christmas", "new", during), "unverified");
    delete process.env.RESEND_API_KEY;
    assert.equal(await claimEventReward(unverified, "christmas", "new", during), "granted");
  });
});

describe("이벤트 목록", () => {
  test("공개 전 이벤트는 목록과 페이지에 나오지 않는다", () => {
    assert.deepEqual(listedEvents(during).map((i) => i.event.slug), ["christmas"]);
    assert.equal(findEvent("christmas-gift", during), null);
    const onGift = listedEvents(kst("2026-12-24T09:00:00"));
    assert.deepEqual(onGift.map((i) => [i.event.slug, i.phase]), [["christmas-gift", "open"], ["christmas", "open"]]);
  });

  test("끝난 이벤트는 진행 중 이벤트 뒤에 남는다", () => {
    const items = listedEvents(kst("2027-01-05T00:00:00"));
    assert.deepEqual(items.map((i) => [i.event.slug, i.phase]), [["christmas", "open"], ["christmas-gift", "ended"]]);
  });
});
