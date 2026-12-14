import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFileSync, statSync } from "node:fs";
import { after, afterEach, before, beforeEach, describe, test } from "node:test";
import { and, eq } from "drizzle-orm";
import { migrate } from "drizzle-orm/pglite/migrator";
import { closeDb, db, getDb } from "@/db";
import { characters, notifications, pointLots, pointTransactions, user } from "@/db/schema";
import { claimEventReward, eventRewardReport, rewardClaimCount, rewardClaimedAt } from "@/lib/event-rewards";
import { EVENT_RULES, EVENTS, findEvent, kst, listedEvents, openChoices, validateEvent, validateEvents, visibleActions, type SiteEvent } from "@/lib/events";
import { expirePointLots, getBalance, grantPoints, InsufficientPointsError, spendableBalance, spendPoints } from "@/lib/points";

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
  await db.insert(user).values({ id, name: `제작자 ${id.slice(0, 4)}`, email: `${id}@test.local`, emailVerified: true, ...values });
  return id;
}

describe("크리스마스 공모전 제작 크레딧", () => {
  test("고른 부문과 함께 개발용 10,000을 넣고, 1월 10일에 끝나게 하고, 알림을 보낸다", async () => {
    const uid = await newUser();
    assert.equal(await claimEventReward(uid, "christmas", "new", during), "granted");
    assert.equal(await getBalance(uid), 10_000);
    const [lot] = await db.select().from(pointLots).where(eq(pointLots.userId, uid));
    assert.equal(lot.kind, "dev");
    assert.equal(lot.expiresAt?.getTime(), kst("2027-01-10T23:59:59.999").getTime());
    const [tx] = await db.select().from(pointTransactions).where(eq(pointTransactions.userId, uid));
    assert.equal(tx.type, "event_reward");
    assert.equal(tx.description, "크리스마스 공모전 제작 크레딧 (개발용, 크리스마스 신작)");
    const notes = await db.select().from(notifications).where(and(eq(notifications.userId, uid), eq(notifications.type, "reward")));
    assert.equal(notes.length, 1);
    assert.ok(await rewardClaimedAt(uid, reward));
  });

  test("제작 크레딧은 본인 대화와 제작 이미지에만 쓰고 베타 지원금은 그대로 쓴다", async (t) => {
    t.mock.timers.enable({ apis: ["Date"], now: during.getTime() });
    const uid = await newUser();
    const other = await newUser();
    const [mine, theirs] = await db.insert(characters).values([
      { creatorId: uid, name: "내 작품" },
      { creatorId: other, name: "다른 작품" },
    ]).returning({ id: characters.id });
    assert.equal(await claimEventReward(uid, "christmas", "new", during), "granted");
    assert.equal(await spendableBalance(uid, { characterId: mine.id }), 10_000);
    assert.equal(await spendableBalance(uid, { characterId: theirs.id }), 0);
    for (const type of ["chat", "length", "tts", "donation"] as const) {
      await assert.rejects(spendPoints(uid, 10, type, "", { characterId: theirs.id }), InsufficientPointsError);
    }
    await assert.rejects(spendPoints(uid, 10, "image", "", { paidOnly: true, sceneImage: true }), InsufficientPointsError);
    await spendPoints(uid, 100, "chat", "", { characterId: mine.id, bonusOnly: true });
    await spendPoints(uid, 10, "length", "", { characterId: mine.id });
    await spendPoints(uid, 130, "image", "", { paidOnly: true });
    assert.equal(await getBalance(uid), 9760);
    await grantPoints(uid, 100, "beta_creator", "", { kind: "dev", expiresInDays: null });
    await spendPoints(uid, 90, "chat", "", { characterId: theirs.id });
    assert.equal(await spendableBalance(uid, { characterId: theirs.id }), 10);
    await expirePointLots(kst("2027-01-11T00:00:00"));
    assert.equal(await getBalance(uid), 10);
    const renamed = { ...reward, label: "바뀐 이름" };
    assert.equal(await rewardClaimCount(renamed), 1);
    assert.ok(await rewardClaimedAt(uid, renamed));
  });

  test("이야기 더하기와 둘 다는 24일 자정 직전까지만 선택·신청할 수 있다", async () => {
    const last = kst("2026-12-24T23:59:59.999");
    const next = kst("2026-12-25T00:00:00");
    assert.equal(openChoices(reward, last).length, 3);
    assert.deepEqual(openChoices(reward, next).map((c) => c.value), ["new"]);
    for (const choice of ["addon", "both"]) {
      assert.equal(await claimEventReward(await newUser(), "christmas", choice, last), "granted");
      assert.equal(await claimEventReward(await newUser(), "christmas", choice, next), "closed");
    }
    assert.equal(await claimEventReward(await newUser(), "christmas", "new", next), "granted");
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
    assert.equal(report.byChoice.find((c) => c.label === "크리스마스 이야기 더하기")?.count, 100);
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
    const before = kst("2026-12-13T23:59:59");
    assert.equal(findEvent("christmas-gift", before), null);
    assert.ok(!listedEvents(before).some((i) => i.event.slug === "christmas-gift"));
    assert.equal(findEvent("christmas-gift", during)?.slug, "christmas-gift");
    assert.deepEqual(listedEvents(during).map((i) => [i.event.slug, i.phase]), [["christmas-gift", "open"], ["christmas", "open"]]);
  });

  test("선물은 14일 자정부터 1월 3일 마지막 순간까지 열리고 쿠폰 등록 화면으로 연결된다", () => {
    const start = kst("2026-12-14T00:00:00");
    const last = kst("2027-01-03T23:59:59.999");
    const end = kst("2027-01-04T00:00:00");
    const gift = findEvent("christmas-gift", start)!;
    const phase = (at: Date) => listedEvents(at).find((i) => i.event.slug === gift.slug)?.phase;
    assert.deepEqual([phase(start), phase(last), phase(end)], ["open", "open", "ended"]);
    assert.equal(visibleActions(gift, last).find((a) => a.primary)?.href, "/store?coupon=AREUNXMAS");
    assert.equal(visibleActions(gift, end).some((a) => a.primary), false);
  });

  test("공개 보류인 이벤트는 공개일이 지나도 목록과 페이지에 나오지 않는다", () => {
    const date = during;
    const held = EVENTS.map((e) => (e.slug === "christmas-gift" ? { ...e, unpublished: true } : e));
    assert.equal(findEvent("christmas-gift", date, held), null);
    assert.deepEqual(listedEvents(date, held).map((i) => i.event.slug), ["christmas"]);
  });

  test("끝난 이벤트는 진행 중 이벤트 뒤에 남는다", () => {
    const items = listedEvents(kst("2027-01-05T00:00:00"));
    assert.deepEqual(items.map((i) => [i.event.slug, i.phase]), [["christmas", "open"], ["christmas-gift", "ended"]]);
  });
});

/** JPEG의 SOF 표시에서 가로·세로를 읽는다 */
function jpegSize(buf: Buffer) {
  let i = 2;
  while (i < buf.length) {
    const marker = buf[i + 1];
    const length = buf.readUInt16BE(i + 2);
    if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) return { height: buf.readUInt16BE(i + 5), width: buf.readUInt16BE(i + 7) };
    i += 2 + length;
  }
  throw new Error("JPEG 크기를 찾지 못했다");
}

describe("이벤트 등록 규칙 (기획 44)", () => {
  test("지금 설정은 규칙을 모두 지킨다", () => {
    assert.deepEqual(validateEvents(), []);
  });

  test("그림 파일이 있고, 적은 크기와 실제 크기가 같고, 300KB 이하다", () => {
    for (const e of EVENTS) {
      const path = `public${e.image.src}`;
      assert.ok(statSync(path).size <= EVENT_RULES.imageMaxBytes, `${path} 파일 크기`);
      if (/\.jpe?g$/.test(path)) assert.deepEqual(jpegSize(readFileSync(path)), { width: e.image.width, height: e.image.height }, path);
    }
  });

  const base = EVENTS.find((e) => e.slug === "christmas")!;
  const broken = (patch: (e: SiteEvent) => SiteEvent) => validateEvent(patch(base)).join("\n");

  test("기간 순서가 어긋나면 막는다", () => {
    assert.match(broken((e) => ({ ...e, endsAt: e.startsAt })), /시작이 끝보다/);
    assert.match(broken((e) => ({ ...e, reward: { ...e.reward!, closesAt: kst("2027-02-01T00:00:00") } })), /신청 기간이 이벤트 기간 밖/);
    assert.match(broken((e) => ({ ...e, reward: { ...e.reward!, expiresAt: kst("2026-12-20T00:00:00") } })), /신청 마감 전에 끝난다/);
  });

  test("크라운 규칙: 한 계정 5만, 합계 200만, 보너스는 마감 뒤 30일 안, 유료 크라운 금지", () => {
    assert.match(broken((e) => ({ ...e, reward: { ...e.reward!, amount: 60_000 } })), /한 계정 크라운/);
    assert.match(broken((e) => ({ ...e, reward: { ...e.reward!, cap: 300 } })), /혜택 합계/);
    assert.match(
      broken((e) => ({ ...e, endsAt: kst("2027-03-01T00:00:00"), reward: { ...e.reward!, kind: "bonus", expiresAt: kst("2027-02-15T00:00:00") } })),
      /30일 안에/,
    );
    assert.match(broken((e) => ({ ...e, reward: { ...e.reward!, kind: "paid" as "dev" } })), /유료 크라운 금지/);
  });

  test("그림 규격과 문장 규칙", () => {
    assert.match(broken((e) => ({ ...e, image: { ...e.image, width: 1080, height: 1350 } })), /가로가 1200보다|비율이 16:9/);
    assert.match(broken((e) => ({ ...e, summary: "공모전 \u2014 총상금" })), /줄표/);
    assert.match(broken((e) => ({ ...e, slug: "Christmas Event" })), /주소는/);
  });

  test("주소와 혜택 이름이 겹치면 막는다", () => {
    assert.match(validateEvents([base, { ...base }]).join("\n"), /이벤트 주소 'christmas'가 겹친다/);
  });
});
