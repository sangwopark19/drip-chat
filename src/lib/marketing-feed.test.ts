import assert from "node:assert/strict";
import { after, before, describe, test } from "node:test";
import { eq } from "drizzle-orm";
import { migrate } from "drizzle-orm/pglite/migrator";
import { nanoid } from "nanoid";
import { closeDb, db, getDb } from "@/db";
import { characters, chatRooms, checkIns, creatorGrants, messages, orders, referrals, session, user } from "@/db/schema";
import { feedRangeError, marketingDaily } from "./marketing-feed";

/*
 * 마케팅 일 집계 테스트. 메모리 PGlite에 실제 마이그레이션을 적용한다. 실행: pnpm test
 */

process.env.PGLITE_DIR = "memory://";
delete process.env.DATABASE_URL;

before(async () => {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  await migrate(getDb() as any, { migrationsFolder: "./drizzle" });
});
after(() => closeDb());

const kst = (day: string, time = "12:00:00") => new Date(`${day}T${time}+09:00`);

async function newUser(day: string, signupRef = "", patch: Partial<typeof user.$inferInsert> = {}) {
  const id = `u_${nanoid(10)}`;
  await db.insert(user).values({ id, name: "이용자", email: `${id}@t.io`, signupRef, createdAt: kst(day), ...patch });
  return id;
}

let roomSeq = 0;
async function newRoom(userId: string) {
  const [character] = await db
    .insert(characters)
    .values({ creatorId: userId, name: `캐릭터${++roomSeq}`, status: "published", visibility: "public" })
    .returning({ id: characters.id });
  const [room] = await db.insert(chatRooms).values({ userId, characterId: character.id }).returning({ id: chatRooms.id });
  return room.id;
}

async function say(roomId: string, day: string, times = 1, role = "user") {
  await db.insert(messages).values(Array.from({ length: times }, () => ({ id: nanoid(), roomId, role, content: "안녕", createdAt: kst(day) })));
}

async function pay(userId: string | null, day: string, amount: number, patch: Partial<typeof orders.$inferInsert> = {}) {
  await db.insert(orders).values({
    id: `ord_${nanoid(8)}`,
    userId,
    kind: "charge",
    productId: "p",
    orderName: "충전",
    amount,
    status: "paid",
    provider: "toss",
    paidAt: kst(day),
    ...patch,
  });
}

const pick = (rows: Awaited<ReturnType<typeof marketingDaily>>, day: string, ref: string) => rows.find((r) => r.day === day && r.ref === ref);

describe("기간 확인", () => {
  test("날짜 형식·순서·길이를 본다", () => {
    assert.equal(feedRangeError("2026-12-01", "2026-12-08"), null);
    assert.equal(feedRangeError("2026-12-01", "2026-12-01"), null);
    assert.ok(feedRangeError("2026-12-08", "2026-12-01"));
    assert.ok(feedRangeError("2026-13-01", "2026-12-01"));
    assert.ok(feedRangeError("2026-02-30", "2026-03-01"));
    assert.ok(feedRangeError(null, "2026-12-01"));
    assert.ok(feedRangeError("2026-01-01", "2026-12-01"));
  });
});

describe("가입한 날 줄", () => {
  test("유입 코드마다 가입 수를 세고 한국 시간으로 날짜를 가른다", async () => {
    await newUser("2026-03-02", "hub-x");
    await newUser("2026-03-02", "hub-x", { createdAt: kst("2026-03-02", "00:10:00") });
    await newUser("2026-03-02", "", { createdAt: kst("2026-03-02", "23:50:00") });
    await newUser("2026-03-03", "hub-x", { createdAt: kst("2026-03-03", "00:10:00") });
    const rows = await marketingDaily("2026-03-02", "2026-03-02");
    assert.equal(pick(rows, "2026-03-02", "hub-x")?.signups, 2);
    assert.equal(pick(rows, "2026-03-02", "")?.signups, 1);
    assert.equal(rows.length, 2);
  });

  test("3일 활성: 7일 안에 출석 3일 또는 보낸 대화 30회", async () => {
    const attended = await newUser("2026-04-01", "a3");
    await db.insert(checkIns).values(["2026-04-01", "2026-04-03", "2026-04-07"].map((day) => ({ userId: attended, day })));
    const late = await newUser("2026-04-01", "a3");
    await db.insert(checkIns).values(["2026-04-01", "2026-04-02", "2026-04-08"].map((day) => ({ userId: late, day })));
    const talker = await newUser("2026-04-01", "a3");
    await say(await newRoom(talker), "2026-04-02", 30);
    const listener = await newUser("2026-04-01", "a3");
    const room = await newRoom(listener);
    await say(room, "2026-04-02", 29);
    await say(room, "2026-04-02", 40, "assistant");
    await say(room, "2026-04-08", 5);
    const row = pick(await marketingDaily("2026-04-01", "2026-04-01"), "2026-04-01", "a3");
    assert.equal(row?.signups, 4);
    assert.equal(row?.active3, 2);
  });

  test("7일 잔존: 가입 7일 뒤 날짜에 출석·대화·로그인 갱신이 있다", async () => {
    const byCheckIn = await newUser("2026-05-01", "r7");
    await db.insert(checkIns).values({ userId: byCheckIn, day: "2026-05-08" });
    const byChat = await newUser("2026-05-01", "r7");
    await say(await newRoom(byChat), "2026-05-08");
    const bySession = await newUser("2026-05-01", "r7");
    await db.insert(session).values({ id: nanoid(), token: nanoid(), userId: bySession, expiresAt: kst("2026-06-08"), createdAt: kst("2026-05-01"), updatedAt: kst("2026-05-08") });
    const dayEarly = await newUser("2026-05-01", "r7");
    await db.insert(checkIns).values({ userId: dayEarly, day: "2026-05-07" });
    await newUser("2026-05-01", "r7");
    const row = pick(await marketingDaily("2026-05-01", "2026-05-01"), "2026-05-01", "r7");
    assert.equal(row?.signups, 5);
    assert.equal(row?.retained7, 3);
  });
});

describe("결제한 날 줄", () => {
  test("첫 결제한 사람 수와 결제액을 결제한 날에 붙이고 시험·취소 주문은 뺀다", async () => {
    const first = await newUser("2026-06-01", "pay");
    await pay(first, "2026-06-10", 9900);
    await pay(first, "2026-06-10", 5000, { paidAt: kst("2026-06-10", "18:00:00") });
    await pay(first, "2026-06-11", 3000);
    const second = await newUser("2026-06-01", "pay");
    await pay(second, "2026-06-09", 1000, { provider: "firstpay_test" });
    await pay(second, "2026-06-09", 5000, { provider: "toss_test" });
    await pay(second, "2026-06-09", 2000, { status: "canceled" });
    await pay(second, "2026-06-11", 7000);
    await pay(null, "2026-06-11", 4000);
    const rows = await marketingDaily("2026-06-09", "2026-06-11");
    assert.deepEqual(
      rows.map((r) => [r.day, r.ref, r.firstPaid, r.revenue]),
      [
        ["2026-06-10", "pay", 1, 14900],
        ["2026-06-11", "", 0, 4000],
        ["2026-06-11", "pay", 1, 10000],
      ],
    );
    assert.equal(pick(await marketingDaily("2026-06-01", "2026-06-01"), "2026-06-01", "pay")?.revenue, 0);
  });
});

describe("선정한 날 줄", () => {
  test("파운딩 제작자가 된 날에 유입 코드로 센다", async () => {
    await newUser("2026-07-01", "maker", { foundingStatus: "active", foundingSince: kst("2026-07-05") });
    await newUser("2026-07-01", "maker");
    const rows = await marketingDaily("2026-07-05", "2026-07-05");
    assert.deepEqual(rows, [
      { day: "2026-07-05", ref: "maker", signups: 0, active3: 0, retained7: 0, firstPaid: 0, revenue: 0, selected: 1, newCreators: 0, secondWorks: 0, grants: 0, referrals: 0 },
    ]);
  });
});

async function publish(creatorId: string, day: string | null, time = "12:00:00") {
  const [row] = await db
    .insert(characters)
    .values({ creatorId, name: `작품${++roomSeq}`, status: "published", visibility: "public", publishedAt: day ? kst(day, time) : null })
    .returning({ id: characters.id });
  return row.id;
}

describe("제작자 줄", () => {
  test("첫 작품과 둘째 작품을 공개한 날에 제작자의 유입 코드로 센다", async () => {
    const one = await newUser("2026-08-01", "fan-a");
    await publish(one, null);
    await publish(one, "2026-08-03");
    await publish(one, "2026-08-05");
    await publish(one, "2026-08-06");
    const two = await newUser("2026-08-01", "fan-a");
    await publish(two, "2026-08-05", "00:10:00");
    const old = await newUser("2026-07-01", "fan-b");
    await publish(old, "2026-07-20");
    await publish(old, "2026-08-05");
    const rows = await marketingDaily("2026-08-03", "2026-08-06");
    assert.deepEqual(
      rows.map((r) => [r.day, r.ref, r.newCreators, r.secondWorks]),
      [
        ["2026-08-03", "fan-a", 1, 0],
        ["2026-08-05", "fan-a", 1, 1],
        ["2026-08-05", "fan-b", 0, 1],
      ],
    );
  });

  test("삭제한 작품은 공개 순위와 지원금 작품 수에서 뺀다", async () => {
    const maker = await newUser("2026-08-10", "removed");
    const removed = await publish(maker, "2026-08-11");
    await publish(maker, "2026-08-12");
    await db.insert(creatorGrants).values({ creatorId: maker, characterId: removed, kind: "first", stars: 100, createdAt: kst("2026-08-12") });
    await db.update(characters).set({ status: "deleted" }).where(eq(characters.id, removed));
    const rows = await marketingDaily("2026-08-11", "2026-08-12");
    assert.deepEqual(rows.map((r) => [r.day, r.newCreators, r.secondWorks, r.grants]), [["2026-08-12", 1, 0, 0]]);
  });

  test("첫 공개 지원금은 준 날에 작품 수로 세고 성과 지원금은 뺀다", async () => {
    const maker = await newUser("2026-09-01", "grant");
    const first = await publish(maker, "2026-09-02");
    const second = await publish(maker, "2026-09-03");
    await db.insert(creatorGrants).values([
      { characterId: first, kind: "first", creatorId: maker, stars: 100, createdAt: kst("2026-09-10") },
      { characterId: second, kind: "first", creatorId: maker, stars: 100, createdAt: kst("2026-09-10") },
      { characterId: first, kind: "perf_1", creatorId: maker, stars: 300, createdAt: kst("2026-09-10") },
    ]);
    assert.equal(pick(await marketingDaily("2026-09-10", "2026-09-10"), "2026-09-10", "grant")?.grants, 2);
  });

  test("추천인 등록은 등록한 날에 추천한 사람의 유입 코드로 센다", async () => {
    const referrer = await newUser("2026-10-01", "relay");
    const a = await newUser("2026-10-02", "other");
    const b = await newUser("2026-10-02", "");
    await db.insert(referrals).values([
      { refereeId: a, referrerId: referrer, createdAt: kst("2026-10-05") },
      { refereeId: b, referrerId: referrer, createdAt: kst("2026-10-05", "23:30:00") },
    ]);
    const rows = await marketingDaily("2026-10-05", "2026-10-05");
    assert.equal(pick(rows, "2026-10-05", "relay")?.referrals, 2);
    assert.equal(pick(rows, "2026-10-05", "other"), undefined);
  });
});
