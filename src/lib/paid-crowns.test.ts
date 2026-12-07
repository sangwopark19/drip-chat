import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { after, afterEach, before, beforeEach, describe, test } from "node:test";
import { and, asc, eq, sql } from "drizzle-orm";
import { migrate } from "drizzle-orm/pglite/migrator";
import { closeDb, db, getDb } from "@/db";
import { notifications, orderRefunds, orders, pointLots, pointTransactions, user } from "@/db/schema";
import { PAID_POINT_CLAIM_YEARS } from "@/lib/config";
import { orderRefundDetails, submitOrderRefund, type SubmitRefund } from "@/lib/order-refunds";
import { backfillPaidExpiry, extendPaidLots, lapseExpiredPaidLots, listPaidLots, notifyPaidExpiry, summarizePaidLots } from "@/lib/paid-crowns";
import { endOfKstDay, expiryDayLabel, paidClaimUntil, paidExpiresAt } from "@/lib/paid-expiry";
import { fulfillOrder } from "@/lib/payments";
import { expirePointLots, expireUserLots, getBalance, getWallet, grantPoints, InsufficientPointsError, refundPoints, spendPoints } from "@/lib/points";
import { adjustRefundLots } from "@/lib/refund-entitlements";
import { createRefundRequest, previewRefundRequest } from "@/lib/refund-requests";
import { quoteRefund } from "@/lib/refund-policy";

/*
 * 유료 크라운 유효기간: 지급 때 만료일, 마이그레이션 채우기, 만료(만료분으로 옮김), 30일 전 안내, 연장, 소멸, 만료분 환불.
 * 메모리 PGlite에 실제 마이그레이션을 적용한다. 실행: pnpm test
 */

process.env.PGLITE_DIR = "memory://";
delete process.env.DATABASE_URL;
delete process.env.RESEND_API_KEY;

const DAY = 86_400_000;
const admin = "paid-expiry-admin";
const realFetch = globalThis.fetch;
const kst = (text: string) => new Date(`${text}+09:00`);

before(async () => {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  await migrate(getDb() as any, { migrationsFolder: "./drizzle" });
  await db.insert(user).values({ id: admin, name: "관리자", email: "paid-expiry-admin@test.local", role: "admin" });
});
// 안내·소멸·채우기는 모든 회원의 묶음을 훑는다. 앞 테스트의 묶음이 결과에 섞이지 않게 비운다.
beforeEach(async () => {
  await db.delete(pointLots);
});
afterEach(() => {
  globalThis.fetch = realFetch;
  delete process.env.RESEND_API_KEY;
});
after(() => closeDb());

async function newUser() {
  const id = randomUUID();
  await db.insert(user).values({ id, name: "회원", email: `${id}@test.local` });
  return id;
}

/** 모의 결제(로컬에서는 실결제로 본다)로 5,000 + 보너스 250을 충전한다 */
async function charge(uid?: string) {
  const buyer = uid ?? (await newUser());
  const [order] = await db
    .insert(orders)
    .values({ id: "ord_" + randomUUID().slice(0, 24), userId: buyer, kind: "charge", productId: "drip-5000", orderName: "크라운 5,000 (+250)", amount: 5000, provider: "mock" })
    .returning();
  await fulfillOrder(order.id, { paymentKey: "test-payment-key", method: "카드" });
  return { order, uid: buyer };
}

const lotsOf = (uid: string) => db.select().from(pointLots).where(eq(pointLots.userId, uid)).orderBy(asc(pointLots.createdAt), asc(pointLots.id));
const paidLot = async (uid: string) => (await lotsOf(uid)).find((l) => l.kind === "paid")!;
const ledger = (uid: string, type?: string) =>
  db
    .select()
    .from(pointTransactions)
    .where(and(eq(pointTransactions.userId, uid), type ? eq(pointTransactions.type, type) : undefined));
const notes = (uid: string) => db.select().from(notifications).where(eq(notifications.userId, uid));

/** 한 회원의 만료 정리를 지정한 시각으로 돌린다(차감·cron과 같은 잠금 순서) */
const expireFor = (uid: string, now: Date) =>
  db.transaction(async (tx) => {
    await tx.select({ id: user.id }).from(user).where(eq(user.id, uid)).for("update");
    return expireUserLots(tx, uid, now);
  });

async function refundInput(orderId: string, mode: SubmitRefund["mode"], quantity: number): Promise<SubmitRefund> {
  const details = (await orderRefundDetails(orderId))!;
  const expected = quoteRefund(details.terms, mode, quantity);
  if (typeof expected === "string") throw new Error(expected);
  return { id: randomUUID(), orderId, mode, expected, reason: "유효기간 만료분 환불 요청", previousAmount: details.order.refundedAmount, unusedPassConfirmed: false, external: false };
}

describe("유효기간 부여", () => {
  test("유료 크라운은 지급 경로와 관계없이 만든 날부터 1년이고, 보너스·개발용은 원래 규칙 그대로다", async () => {
    const { uid } = await charge();
    await grantPoints(uid, 700, "admin", "운영자 유료 지급", { kind: "paid" });
    await grantPoints(uid, 300, "admin", "만료 없는 보너스", { expiresInDays: null });
    await grantPoints(uid, 300, "admin", "개발용", { kind: "dev", expiresInDays: null });
    await grantPoints(uid, 100, "checkin", "출석", { expiresInDays: 7 });
    // 묶음을 모르는 사용 취소는 같은 종류의 새 묶음으로 돌아온다.
    await refundPoints(uid, { paid: 50, bonus: 0 }, "부분 사용 취소");
    const lots = await lotsOf(uid);
    const paid = lots.filter((l) => l.kind === "paid");
    assert.deepEqual(paid.map((l) => l.amount).sort((a, b) => a - b), [50, 700, 5000]);
    for (const lot of paid) {
      assert.ok(lot.expiresAt);
      // 자정 직전에 만든 묶음은 지급 시각과 DB 시각의 날짜가 하루 다를 수 있다.
      const candidates = [paidExpiresAt(lot.createdAt).getTime(), paidExpiresAt(new Date(lot.createdAt.getTime() + 60_000)).getTime()];
      assert.ok(candidates.includes(lot.expiresAt.getTime()), `${lot.amount}: ${lot.expiresAt.toISOString()}`);
      assert.equal(lot.expiredRemaining, 0);
    }
    // 충전 보너스·개발용은 만료가 없고, 이벤트 보너스는 지정한 기간이다.
    assert.deepEqual(
      lots.filter((l) => l.kind !== "paid" && l.source !== "checkin").map((l) => l.expiresAt),
      [null, null, null],
    );
    const event = lots.find((l) => l.source === "checkin")!;
    assert.ok(Math.abs(event.expiresAt!.getTime() - Date.now() - 7 * DAY) < 60_000);
  });

  test("마이그레이션의 채우기 SQL과 일일 채우기가 약관대로 같은 날짜를 만든다", async () => {
    const uid = await newUser();
    const cases = [
      { createdAt: kst("2026-10-30T10:00:00"), until: "2027-12-07" }, // 시행일 전 충전 → 시행일에 충전한 것으로 본다
      { createdAt: kst("2026-12-06T23:59:59"), until: "2027-12-07" },
      { createdAt: kst("2026-12-07T00:00:00"), until: "2027-12-07" }, // 시행일 당일
      { createdAt: new Date("2026-12-07T15:30:00Z"), until: "2027-12-08" }, // 한국 시각으로는 12월 8일 00:30
      { createdAt: kst("2027-03-10T14:20:00"), until: "2028-03-10" },
      { createdAt: kst("2028-02-29T12:00:00"), until: "2029-02-28" }, // 다음 해에 없는 날 → 그 달 말일
    ];
    const keep = kst("2030-01-01T00:00:00");
    const insert = async () => {
      await db.delete(pointLots);
      await db.insert(pointLots).values([
        ...cases.map((c, i) => ({ userId: uid, kind: "paid", amount: i + 1, remaining: i + 1, source: "charge", createdAt: c.createdAt })),
        { userId: uid, kind: "paid", amount: 90, remaining: 90, source: "charge", createdAt: kst("2026-11-01T00:00:00"), expiresAt: keep },
        { userId: uid, kind: "bonus", amount: 91, remaining: 91, source: "charge", createdAt: kst("2026-11-01T00:00:00") },
        { userId: uid, kind: "dev", amount: 92, remaining: 92, source: "charge", createdAt: kst("2026-11-01T00:00:00") },
      ]);
    };
    const check = async () => {
      const lots = await lotsOf(uid);
      for (const [i, c] of cases.entries()) {
        const lot = lots.find((l) => l.amount === i + 1)!;
        assert.equal(lot.expiresAt?.toISOString(), endOfKstDay(c.until).toISOString(), `${c.createdAt.toISOString()}`);
        assert.equal(lot.expiresAt?.getTime(), paidExpiresAt(c.createdAt).getTime());
      }
      // 이미 만료일이 있는 유료 묶음과 다른 종류의 묶음은 건드리지 않는다.
      assert.equal(lots.find((l) => l.amount === 90)!.expiresAt?.getTime(), keep.getTime());
      assert.equal(lots.find((l) => l.amount === 91)!.expiresAt, null);
      assert.equal(lots.find((l) => l.amount === 92)!.expiresAt, null);
    };

    const statement = /UPDATE "point_lots"[\s\S]*?;/.exec(readFileSync("./drizzle/0028_paid_crown_expiry.sql", "utf8"))?.[0];
    assert.ok(statement, "마이그레이션에 유효기간 채우기 UPDATE가 있어야 한다");
    await insert();
    await db.execute(sql.raw(statement));
    await check();

    // 마이그레이션 뒤 이전 코드가 만든 묶음(만료일 없음)은 일일 작업이 같은 계산으로 채운다.
    await insert();
    assert.equal(await backfillPaidExpiry(), cases.length);
    await check();
    assert.equal(await backfillPaidExpiry(), 0);
  });
});

describe("유효기간 만료", () => {
  test("끝나는 순간에 만료분으로 옮기고 잔액·원장·알림을 맞춘다(1밀리초 전까지는 쓸 수 있다)", async () => {
    const uid = await newUser();
    await grantPoints(uid, 1000, "charge", "충전");
    await grantPoints(uid, 200, "event", "이벤트 보너스");
    const lot = await paidLot(uid);
    const end = lot.expiresAt!;
    // 보너스도 같은 때 끝나게 맞춰 한 번의 정리에서 둘을 따로 적는지 본다.
    await db.update(pointLots).set({ expiresAt: end }).where(and(eq(pointLots.userId, uid), eq(pointLots.kind, "bonus")));
    await spendPoints(uid, 300, "image", "이미지 생성", { onlyKind: "paid" });

    assert.equal(await expirePointLots(new Date(end.getTime() - 1)), 0);
    assert.equal(await getBalance(uid), 900);
    assert.equal((await paidLot(uid)).remaining, 700);

    assert.equal(await expirePointLots(end), 1);
    const after = await paidLot(uid);
    assert.deepEqual([after.remaining, after.expiredRemaining, after.lapsedAt], [0, 700, null]);
    assert.equal(after.expiresAt?.getTime(), end.getTime());
    assert.equal(await getBalance(uid), 0);
    assert.deepEqual((await lotsOf(uid)).filter((l) => l.kind === "bonus").map((l) => [l.remaining, l.expiredRemaining]), [[0, 0]]);

    // 보너스와 유료를 따로 적고, 원장의 잔액이 이어진다.
    const rows = (await ledger(uid, "expire")).map((t) => [t.description, t.amount, t.bonusAmount, t.balanceAfter]);
    assert.deepEqual(rows.sort((a, b) => Number(b[3]) - Number(a[3])), [
      ["보너스 크라운 유효기간 만료", -200, -200, 700],
      ["충전 크라운 유효기간 만료", -700, 0, 0],
    ]);
    const all = await ledger(uid);
    assert.equal(all.reduce((sum, t) => sum + t.amount, 0), 0);

    const [note] = await notes(uid);
    assert.equal(note.title, "충전 크라운 700개의 유효기간이 끝났어요");
    assert.match(note.body, /90%를 환불받을 수 있어요/);
    assert.equal(note.href, "/store#paid-validity");

    // 다시 돌려도 중복으로 빼거나 알리지 않는다.
    assert.equal(await expirePointLots(new Date(end.getTime() + DAY)), 0);
    assert.equal((await ledger(uid, "expire")).length, 2);
    assert.equal((await notes(uid)).length, 1);

    // 화면: 쓸 수 있는 수량은 없고 만료분으로 보인다.
    const view = await listPaidLots(uid, { now: end });
    assert.deepEqual(view.map((l) => [l.state, l.remaining, l.expired, l.claimUntil.getTime()]), [["expired", 0, 700, paidClaimUntil(lot.createdAt).getTime()]]);
    const summary = summarizePaidLots(view);
    assert.deepEqual([summary.nextExpiry, summary.expiringSoon, summary.expired], [null, 0, 700]);
    assert.equal((await getWallet(uid)).paid, 0);
  });

  test("일일 정리 전이라도 유효기간이 지난 유료 크라운은 쓸 수 없고, 쓰려는 순간 만료분으로 옮겨진다", async () => {
    const uid = await newUser();
    await grantPoints(uid, 1000, "charge", "충전");
    await db.update(pointLots).set({ expiresAt: new Date(Date.now() - 1000) }).where(eq(pointLots.userId, uid));
    // 화면은 정리 전에도 만료분으로 보여 준다.
    assert.deepEqual((await listPaidLots(uid)).map((l) => [l.state, l.remaining, l.expired]), [["expired", 0, 1000]]);
    await assert.rejects(spendPoints(uid, 1, "image", "이미지 생성", { onlyKind: "paid" }), InsufficientPointsError);
  });

  test("만료 뒤에 실패한 답변의 사용 취소가 같은 묶음으로 돌아와도 다음 정리에서 만료분이 된다", async () => {
    const uid = await newUser();
    await grantPoints(uid, 1000, "charge", "충전");
    const spent = await spendPoints(uid, 400, "chat", "대화", { onlyKind: "paid" });
    const end = (await paidLot(uid)).expiresAt!;
    await expireFor(uid, end);
    await refundPoints(uid, spent, "답변 실패");
    assert.deepEqual([(await paidLot(uid)).remaining, (await paidLot(uid)).expiredRemaining], [400, 600]);
    await expireFor(uid, end);
    assert.deepEqual([(await paidLot(uid)).remaining, (await paidLot(uid)).expiredRemaining], [0, 1000]);
    assert.equal(await getBalance(uid), 0);
  });
});

describe("유효기간 30일 전 안내", () => {
  test("30일 전부터 묶음마다 한 번만 앱 알림을 보낸다", async () => {
    const uid = await newUser();
    await grantPoints(uid, 1000, "charge", "충전");
    const end = (await paidLot(uid)).expiresAt!;
    // 30일보다 1밀리초 이르면 아직 보내지 않는다.
    assert.deepEqual(await notifyPaidExpiry(new Date(end.getTime() - 30 * DAY - 1)), { users: 0, lots: 0, mails: 0, mailFailed: 0 });
    const at = new Date(end.getTime() - 30 * DAY);
    // 같은 때 두 번 실행돼도 한 번만 나간다.
    const runs = await Promise.all([notifyPaidExpiry(at), notifyPaidExpiry(at)]);
    assert.equal(runs[0].users + runs[1].users, 1);
    assert.equal(runs[0].lots + runs[1].lots, 1);
    assert.deepEqual(await notifyPaidExpiry(new Date(at.getTime() + DAY)), { users: 0, lots: 0, mails: 0, mailFailed: 0 });
    const sent = await notes(uid);
    assert.equal(sent.length, 1);
    assert.equal(sent[0].title, `충전 크라운 1,000개의 유효기간이 ${expiryDayLabel(end)}에 끝나요`);
    assert.match(sent[0].body, new RegExp(`1년 연장할 수 있어요\\(충전한 날부터 ${PAID_POINT_CLAIM_YEARS}년까지\\)`));
    assert.equal(sent[0].href, "/store#paid-validity");
    assert.equal((await paidLot(uid)).expiryNotifiedAt?.getTime(), at.getTime());
  });

  test("다 쓴 묶음과 이미 끝난 묶음은 알리지 않는다", async () => {
    const used = await newUser();
    await grantPoints(used, 500, "charge", "충전");
    await spendPoints(used, 500, "image", "이미지 생성", { onlyKind: "paid" });
    const ended = await newUser();
    await grantPoints(ended, 500, "charge", "충전");
    const end = (await paidLot(ended)).expiresAt!;
    assert.deepEqual(await notifyPaidExpiry(end), { users: 0, lots: 0, mails: 0, mailFailed: 0 });
    assert.equal((await notes(used)).length + (await notes(ended)).length, 0);
  });

  test("안내 대상을 고른 뒤 표시를 남기기 전에 연장된 묶음은 알리지 않고, 새 만료일 30일 전에 알린다", async (t) => {
    const uid = await newUser();
    await grantPoints(uid, 1000, "charge", "충전");
    const end = (await paidLot(uid)).expiresAt!;
    const at = new Date(end.getTime() - 10 * DAY);
    // 안내가 대상을 조회한 직후(표시를 남기는 트랜잭션을 열기 직전)에 회원이 연장한 상황을 만든다.
    const real = getDb() as unknown as { transaction: (...args: unknown[]) => unknown };
    const transaction = real.transaction.bind(real);
    let stepped = false;
    t.mock.method(real, "transaction", async (...args: unknown[]) => {
      if (!stepped) {
        stepped = true;
        assert.equal((await extendPaidLots(uid, { noticeWindowOnly: true, now: at })).length, 1);
      }
      return transaction(...args);
    });
    assert.deepEqual(await notifyPaidExpiry(at), { users: 0, lots: 0, mails: 0, mailFailed: 0 });
    t.mock.restoreAll();
    assert.ok(stepped);

    const lot = await paidLot(uid);
    assert.equal(expiryDayLabel(lot.expiresAt!), expiryDayLabel(end).replace(/^\d+/, (y) => String(Number(y) + 1)));
    // 늘어난 유효기간을 미리 알리지 않았고, 표시도 남기지 않았다.
    assert.equal(lot.expiryNotifiedAt, null);
    assert.equal((await notes(uid)).length, 0);
    // 그래서 새 만료일 30일 전에 안내가 나간다.
    const next = new Date(lot.expiresAt!.getTime() - 30 * DAY);
    assert.deepEqual(await notifyPaidExpiry(new Date(next.getTime() - 1)), { users: 0, lots: 0, mails: 0, mailFailed: 0 });
    assert.deepEqual(await notifyPaidExpiry(next), { users: 1, lots: 1, mails: 0, mailFailed: 0 });
    assert.equal((await notes(uid))[0].title, `충전 크라운 1,000개의 유효기간이 ${expiryDayLabel(lot.expiresAt!)}에 끝나요`);
  });

  test("메일도 한 번 보내고, 발송이 실패하면 한 번 더 시도한 뒤 기록만 남기고 다시 보내지 않는다", async () => {
    process.env.RESEND_API_KEY = "fixture-mail";
    const mails: { to: string[]; subject: string; html: string }[] = [];
    let fail = false;
    globalThis.fetch = async (url, init) => {
      assert.equal(String(url), "https://api.resend.com/emails");
      mails.push(JSON.parse(String(init?.body)));
      return fail ? new Response("down", { status: 500 }) : Response.json({ id: "fixture" });
    };
    const uid = await newUser();
    await grantPoints(uid, 1000, "charge", "충전");
    await grantPoints(uid, 2000, "charge", "충전");
    const [first, second] = await lotsOf(uid);
    const end = first.expiresAt!;
    const earlier = new Date(end.getTime() - 5 * DAY);
    await db.update(pointLots).set({ expiresAt: earlier }).where(eq(pointLots.id, second.id));
    const at = new Date(end.getTime() - 20 * DAY);

    assert.deepEqual(await notifyPaidExpiry(at), { users: 1, lots: 2, mails: 1, mailFailed: 0 });
    assert.equal(mails.length, 1);
    assert.deepEqual(mails[0].to, [`${uid}@test.local`]);
    assert.match(mails[0].subject, /충전 크라운 유효기간이 곧 끝나요/);
    // 먼저 끝나는 날부터 날짜별 수량을 알려 준다.
    assert.ok(mails[0].html.includes(`${expiryDayLabel(earlier)}까지 2,000개, ${expiryDayLabel(end)}까지 1,000개`));
    assert.ok(mails[0].html.includes("/store#paid-validity"));
    assert.equal((await notes(uid))[0].title, `충전 크라운 3,000개의 유효기간이 ${expiryDayLabel(earlier)}부터 끝나요`);
    assert.deepEqual(await notifyPaidExpiry(new Date(at.getTime() + DAY)), { users: 0, lots: 0, mails: 0, mailFailed: 0 });
    assert.equal(mails.length, 1);

    // 발송 실패: 한 번 더 시도하고, 그래도 안 되면 앱 알림만 간 것으로 둔다.
    fail = true;
    mails.length = 0;
    const errors: unknown[][] = [];
    const realError = console.error;
    console.error = (...args: unknown[]) => void errors.push(args);
    try {
      const other = await newUser();
      await grantPoints(other, 700, "charge", "충전");
      const otherEnd = (await paidLot(other)).expiresAt!;
      const when = new Date(otherEnd.getTime() - DAY);
      assert.deepEqual(await notifyPaidExpiry(when), { users: 1, lots: 1, mails: 0, mailFailed: 1 });
      assert.equal(mails.length, 2);
      assert.equal((await notes(other)).length, 1);
      assert.ok(errors.some((e) => e[0] === "[paid-expiry:mail]" && e[1] === other));
      assert.deepEqual(await notifyPaidExpiry(when), { users: 0, lots: 0, mails: 0, mailFailed: 0 });
      assert.equal(mails.length, 2);
    } finally {
      console.error = realError;
    }
  });
});

describe("유효기간 연장", () => {
  test("회원은 끝나기 30일 전부터, 한 번에 1년씩 늘릴 수 있고 안내 표시가 다시 비워진다", async () => {
    const uid = await newUser();
    await grantPoints(uid, 1000, "charge", "충전");
    const lot = await paidLot(uid);
    const end = lot.expiresAt!;
    assert.deepEqual(await extendPaidLots(uid, { noticeWindowOnly: true, now: new Date(end.getTime() - 30 * DAY - 1) }), []);
    const at = new Date(end.getTime() - 30 * DAY);
    await notifyPaidExpiry(at);
    assert.ok((await paidLot(uid)).expiryNotifiedAt);

    const done = await extendPaidLots(uid, { noticeWindowOnly: true, now: at });
    assert.equal(done.length, 1);
    assert.deepEqual([done[0].amount, done[0].restored, done[0].from.getTime()], [1000, false, end.getTime()]);
    const next = (await paidLot(uid)).expiresAt!;
    assert.equal(next.getTime(), done[0].to.getTime());
    assert.equal(expiryDayLabel(next), expiryDayLabel(end).replace(/^\d+/, (y) => String(Number(y) + 1)));
    assert.equal((await paidLot(uid)).expiryNotifiedAt, null);
    // 연장은 수량·잔액·원장을 바꾸지 않는다.
    assert.deepEqual([(await paidLot(uid)).remaining, await getBalance(uid), (await ledger(uid)).length], [1000, 1000, 1]);
    // 늘린 직후에는 다시 30일 전이 아니라 한 번 더 누를 수 없다.
    assert.deepEqual(await extendPaidLots(uid, { noticeWindowOnly: true, now: at }), []);
    // 새 만료일 30일 전에 다시 안내한다.
    assert.equal((await notifyPaidExpiry(new Date(next.getTime() - DAY))).lots, 1);
  });

  test("충전한 날부터 5년이 상한이고, 상한에서 끝나면 환불 신청 기간도 함께 끝난다", async () => {
    const uid = await newUser();
    await grantPoints(uid, 1000, "charge", "충전");
    const lot = await paidLot(uid);
    const cap = paidClaimUntil(lot.createdAt);
    const seen: number[] = [];
    for (let i = 0; i < 10; i++) {
      const current = (await paidLot(uid)).expiresAt!;
      // 운영자는 30일 전이 아니어도 늘릴 수 있다.
      const done = await extendPaidLots(uid, { lotId: lot.id, now: new Date(current.getTime() - 100 * DAY) });
      if (!done.length) break;
      seen.push(done[0].to.getTime());
    }
    assert.equal(seen.length, PAID_POINT_CLAIM_YEARS - 1);
    assert.equal(seen.at(-1), cap.getTime());
    assert.equal((await paidLot(uid)).expiresAt?.getTime(), cap.getTime());
    const [view] = await listPaidLots(uid, { now: new Date(cap.getTime() - DAY) });
    assert.deepEqual([view.state, view.inNoticeWindow, view.nextExpiry], ["live", true, null]);
    assert.equal(summarizePaidLots([view]).extendable, 0);

    await expireFor(uid, cap);
    const ended = await paidLot(uid);
    assert.deepEqual([ended.remaining, ended.expiredRemaining, ended.lapsedAt?.getTime()], [0, 1000, cap.getTime()]);
    assert.match((await notes(uid)).at(-1)!.body, /환불 신청 기간도 함께 끝났어요/);
    // 소멸한 묶음은 회원 화면에서 빠지고, 운영자는 되살릴 수 없다.
    assert.deepEqual(await listPaidLots(uid, { now: cap }), []);
    assert.deepEqual((await listPaidLots(uid, { now: cap, includeLapsed: true })).map((l) => [l.state, l.expired]), [["lapsed", 1000]]);
    assert.deepEqual(await extendPaidLots(uid, { restoreExpired: true, now: new Date(cap.getTime() + 1) }), []);
    assert.equal(await lapseExpiredPaidLots(new Date(cap.getTime() + DAY)), 0);
  });

  test("약관 시행일 전에 충전한 분은 2027-12-07까지이고 2031-12-07까지만 늘릴 수 있다", async () => {
    const uid = await newUser();
    const createdAt = kst("2026-10-30T10:00:00");
    const [lot] = await db
      .insert(pointLots)
      .values({ userId: uid, kind: "paid", amount: 1000, remaining: 1000, source: "charge", createdAt, expiresAt: paidExpiresAt(createdAt) })
      .returning();
    await db.update(user).set({ points: 1000 }).where(eq(user.id, uid));
    assert.equal(lot.expiresAt?.toISOString(), endOfKstDay("2027-12-07").toISOString());
    // 2027-12-07 한국 시각 23:59:59.998까지 쓸 수 있고, 그날이 끝나면 만료분이 된다.
    assert.equal(await expireFor(uid, kst("2027-12-07T23:59:59.998")), 0);
    const ends: string[] = [];
    for (let i = 0; i < 10; i++) {
      const current = (await paidLot(uid)).expiresAt!;
      const done = await extendPaidLots(uid, { noticeWindowOnly: true, now: new Date(current.getTime() - DAY) });
      if (!done.length) break;
      ends.push(done[0].to.toISOString());
    }
    assert.deepEqual(ends, ["2028", "2029", "2030", "2031"].map((y) => endOfKstDay(`${y}-12-07`).toISOString()));
    assert.equal(await expireFor(uid, endOfKstDay("2031-12-07")), 1000);
    assert.ok((await paidLot(uid)).lapsedAt);
  });

  test("끝난 만료분은 운영자만 되살릴 수 있고, 환불 결과를 기다리는 주문은 건드리지 않는다", async () => {
    const { order, uid } = await charge();
    await spendPoints(uid, 2000, "image", "이미지 생성", { onlyKind: "paid" });
    const lot = await paidLot(uid);
    const end = lot.expiresAt!;
    await expireFor(uid, end);
    assert.deepEqual([(await paidLot(uid)).expiredRemaining, await getBalance(uid)], [3000, 250]);
    const later = new Date(end.getTime() + 3 * DAY);
    // 회원 직접 연장과 일반 연장은 끝난 묶음을 되살리지 않는다.
    assert.deepEqual(await extendPaidLots(uid, { noticeWindowOnly: true, now: later }), []);
    assert.deepEqual(await extendPaidLots(uid, { now: later }), []);

    // 결제사 결과를 기다리는 환불이 있으면 보류한다(거절되면 만료분으로 돌아와야 한다).
    const pending = randomUUID();
    await db.insert(orderRefunds).values({ id: pending, orderId: order.id, adminId: admin, reason: "대기", mode: "expired", status: "pending", previousAmount: 0, amount: 900, fee: 100, lots: [] });
    assert.deepEqual(await extendPaidLots(uid, { restoreExpired: true, now: later }), []);
    await db.update(orderRefunds).set({ status: "failed" }).where(eq(orderRefunds.id, pending));

    const done = await extendPaidLots(uid, { lotId: lot.id, restoreExpired: true, now: later });
    assert.deepEqual(done.map((d) => [d.amount, d.restored, d.from.getTime()]), [[3000, true, end.getTime()]]);
    const restored = await paidLot(uid);
    assert.deepEqual([restored.remaining, restored.expiredRemaining, restored.expiryNotifiedAt], [3000, 0, null]);
    assert.equal(restored.expiresAt?.getTime(), done[0].to.getTime());
    assert.ok(done[0].to.getTime() > later.getTime());
    assert.equal(await getBalance(uid), 3250);
    // 만료 때 뺀 것을 같은 종류의 더하기 거래로 되돌린다.
    const rows = (await ledger(uid, "expire")).map((t) => [t.description, t.amount, t.bonusAmount, t.balanceAfter]);
    assert.deepEqual(rows.sort((a, b) => Number(a[1]) - Number(b[1])), [
      ["충전 크라운 유효기간 만료", -3000, 0, 250],
      ["유효기간 연장으로 충전 크라운 복구", 3000, 0, 3250],
    ]);
    assert.equal((await ledger(uid)).reduce((sum, t) => sum + t.amount, 0), 3250);
  });
});

describe("만료분 소멸과 화면 요약", () => {
  test("환불 신청 기간(충전한 날부터 5년)이 끝나면 수량은 남기고 소멸로 표시한다", async () => {
    const { order, uid } = await charge();
    const lot = await paidLot(uid);
    await expireFor(uid, lot.expiresAt!);
    const cap = paidClaimUntil(lot.createdAt);
    assert.equal(await lapseExpiredPaidLots(new Date(cap.getTime() - 1)), 0);
    assert.equal((await paidLot(uid)).lapsedAt, null);
    const before = (await ledger(uid)).length;
    assert.equal(await lapseExpiredPaidLots(cap), 1);
    const gone = await paidLot(uid);
    assert.deepEqual([gone.remaining, gone.expiredRemaining, gone.lapsedAt?.getTime()], [0, 5000, cap.getTime()]);
    // 잔액에서는 만료 때 이미 빠졌으므로 원장에 다시 적지 않는다.
    assert.equal((await ledger(uid)).length, before);
    assert.equal((await notes(uid)).at(-1)!.title, "유효기간이 지난 충전 크라운 5,000개의 환불 신청 기간이 끝났어요");
    assert.equal(await lapseExpiredPaidLots(new Date(cap.getTime() + DAY)), 0);
    // 소멸한 만료분은 환불 대상이 아니다.
    const details = (await orderRefundDetails(order.id))!;
    assert.equal(details.terms.expiredLeft, 0);
    assert.match(String(quoteRefund(details.terms, "expired", 1)), /만료분이 없어요/);
  });

  test("지갑 요약은 가장 먼저 끝나는 날, 곧 끝나는 수량, 환불할 수 있는 만료분을 나눠 보여 준다", async () => {
    const uid = await newUser();
    const now = kst("2028-06-01T12:00:00");
    const lot = (createdAt: Date, amount: number, over: Partial<typeof pointLots.$inferInsert> = {}) => ({
      userId: uid,
      kind: "paid",
      amount,
      remaining: amount,
      source: "charge",
      createdAt,
      expiresAt: paidExpiresAt(createdAt),
      ...over,
    });
    await db.insert(pointLots).values([
      lot(kst("2028-03-01T10:00:00"), 3000), // 2029-03-01까지
      lot(kst("2027-06-20T10:00:00"), 1200), // 2028-06-20까지 → 30일 안
      lot(kst("2027-05-10T10:00:00"), 800, { remaining: 0, expiredRemaining: 500 }), // 2028-05-10에 끝난 만료분
    ]);
    const lots = await listPaidLots(uid, { now });
    assert.deepEqual(lots.map((l) => [l.state, l.remaining, l.expired, l.inNoticeWindow]), [
      ["expired", 0, 500, false],
      ["live", 1200, 0, true],
      ["live", 3000, 0, false],
    ]);
    const summary = summarizePaidLots(lots);
    assert.equal(summary.nextExpiry?.toISOString(), endOfKstDay("2028-06-20").toISOString());
    assert.deepEqual([summary.expiringSoon, summary.extendable, summary.expired], [1200, 1200, 500]);
    assert.equal(summary.expiredClaimUntil?.toISOString(), endOfKstDay("2032-05-10").toISOString());
    assert.equal(lots[1].nextExpiry?.toISOString(), endOfKstDay("2029-06-20").toISOString());
  });

  test("소멸한 만료분이 아무리 쌓여도 쓸 수 있는 충전분과 환불 대상이 목록·요약에서 빠지지 않는다", async () => {
    const uid = await newUser();
    const now = kst("2034-06-01T12:00:00");
    const lot = (createdAt: Date, over: Partial<typeof pointLots.$inferInsert> = {}) => ({
      userId: uid,
      kind: "paid",
      amount: 100,
      remaining: 0,
      expiredRemaining: 100,
      source: "charge",
      createdAt,
      expiresAt: paidExpiresAt(createdAt),
      ...over,
    });
    const minutes = (start: string, i: number) => new Date(kst(start).getTime() + i * 60_000);
    await db.insert(pointLots).values([
      // 충전한 지 5년이 넘어 소멸한 만료분 250건
      ...Array.from({ length: 250 }, (_, i) => lot(minutes("2027-01-05T10:00:00", i), { lapsedAt: kst("2032-01-06T09:00:00") })),
      // 유효기간은 지났지만 아직 환불받을 수 있는 만료분 250건 (2033-03-02에 끝남)
      ...Array.from({ length: 250 }, (_, i) => lot(minutes("2032-03-02T10:00:00", i))),
      // 2034-06-20에 끝나는 충전분 → 30일 안이라 직접 연장할 수 있다
      lot(kst("2033-06-20T10:00:00"), { amount: 1200, remaining: 1200, expiredRemaining: 0 }),
    ]);

    const lots = await listPaidLots(uid, { now });
    assert.equal(lots.length, 251);
    assert.deepEqual([lots.filter((l) => l.state === "expired").length, lots.at(-1)!.state, lots.at(-1)!.remaining], [250, "live", 1200]);
    const summary = summarizePaidLots(lots);
    assert.deepEqual([summary.expired, summary.expiringSoon, summary.extendable], [25_000, 1200, 1200]);
    assert.equal(summary.nextExpiry?.toISOString(), endOfKstDay("2034-06-20").toISOString());

    // 운영자 화면은 소멸분까지 보되, 쓸 수 있는 묶음·환불 대상 뒤에 둔다.
    const all = await listPaidLots(uid, { includeLapsed: true, now });
    assert.equal(all.length, 501);
    assert.deepEqual(
      all.slice(0, 251).map((l) => l.id),
      lots.map((l) => l.id),
    );
    assert.ok(all.slice(251).every((l) => l.state === "lapsed"));
  });
});

describe("만료분 환불", () => {
  test("남은 만료분의 90%를 돌려주고, 일반 환불과 섞이지 않으며, 잔액은 보너스 회수분만 줄어든다", async () => {
    const { order, uid } = await charge();
    await spendPoints(uid, 2000, "image", "이미지 생성", { onlyKind: "paid" });
    // 유효기간이 지났지만 일일 정리는 아직 돌지 않은 상태
    await db.update(pointLots).set({ expiresAt: new Date(Date.now() - 1000) }).where(and(eq(pointLots.userId, uid), eq(pointLots.kind, "paid")));
    const details = (await orderRefundDetails(order.id))!;
    assert.deepEqual([details.terms.crownsLeft, details.terms.expiredLeft, details.terms.bonusLeft, details.terms.withinWeek], [0, 3000, 250, true]);
    // 결제 후 7일 안이어도 만료분은 청약철회·일반 환불 기준으로 환불하지 않는다.
    assert.equal(quoteRefund(details.terms, "withdrawal", 3000), "이 주문에 남은 충전 크라운이 없어요.");

    // 일부만 환불: 5,000원 × 1,000 ÷ 5,000 × 90% = 900원
    const part = await refundInput(order.id, "expired", 1000);
    assert.deepEqual(part.expected, { amount: 900, fee: 100, crowns: 1000, bonus: 250 });
    const first = await submitOrderRefund(part, admin);
    assert.deepEqual([first.status, first.mode, first.amount, first.fee], ["completed", "expired", 900, 100]);
    assert.deepEqual(first.lots.find((l) => l.kind === "paid"), { id: (await paidLot(uid)).id, kind: "paid", take: 1000, expired: true });
    let lot = await paidLot(uid);
    assert.deepEqual([lot.remaining, lot.expiredRemaining], [0, 2000]);
    assert.equal(await getBalance(uid), 0);
    let state = (await orderRefundDetails(order.id))!;
    assert.deepEqual([state.order.refundedAmount, state.order.status, state.terms.expiredLeft, state.terms.bonusLeft], [900, "paid", 2000, 0]);
    // 원장: 만료로 3,000이 빠지고, 환불 회수로는 남은 충전 보너스 250만 빠진다.
    assert.deepEqual((await ledger(uid, "expire")).map((t) => [t.amount, t.bonusAmount, t.balanceAfter]), [[-3000, 0, 250]]);
    assert.deepEqual((await ledger(uid, "order_refund")).map((t) => [t.amount, t.bonusAmount, t.balanceAfter]), [[-250, -250, 0]]);
    // 같은 견적을 새 요청번호로 다시 내면 금액이 달라져 거절한다.
    await assert.rejects(submitOrderRefund({ ...part, id: randomUUID() }, admin), /바뀌었어요/);

    // 나머지 전부: 2,000 → 1,800원
    const rest = await refundInput(order.id, "expired", 2000);
    assert.deepEqual(rest.expected, { amount: 1800, fee: 200, crowns: 2000, bonus: 0 });
    assert.equal((await submitOrderRefund(rest, admin)).status, "completed");
    lot = await paidLot(uid);
    assert.deepEqual([lot.remaining, lot.expiredRemaining], [0, 0]);
    state = (await orderRefundDetails(order.id))!;
    assert.deepEqual([state.order.refundedAmount, state.order.status, state.terms.expiredLeft], [2700, "paid", 0]);
    assert.match(String(quoteRefund(state.terms, "expired", 1)), /만료분이 없어요/);
    assert.equal((await ledger(uid, "order_refund")).length, 1);
    assert.equal((await ledger(uid)).reduce((sum, t) => sum + t.amount, 0), 0);
    assert.equal((await notes(uid)).filter((n) => n.title === "결제 환불을 처리했어요").length, 2);
  });

  test("회사 귀책으로 결제 금액을 전부 환불하면 그 결제의 만료분도 함께 정리한다", async () => {
    const { order, uid } = await charge();
    await spendPoints(uid, 2000, "image", "이미지 생성", { onlyKind: "paid" });
    await expireFor(uid, (await paidLot(uid)).expiresAt!);
    // 만료 정리를 미래 시각으로 돌렸으므로 실제 시각 기준으로도 끝난 묶음으로 맞춘다.
    await db.update(pointLots).set({ expiresAt: new Date(Date.now() - 1000) }).where(and(eq(pointLots.userId, uid), eq(pointLots.kind, "paid")));
    const input = await refundInput(order.id, "service_error", 0);
    assert.deepEqual(input.expected, { amount: 5000, fee: 0, crowns: 0, bonus: 250 });
    assert.equal((await submitOrderRefund(input, admin)).status, "completed");
    const lot = await paidLot(uid);
    assert.deepEqual([lot.remaining, lot.expiredRemaining], [0, 0]);
    const state = (await orderRefundDetails(order.id))!;
    assert.deepEqual([state.order.status, state.order.refundedAmount, state.terms.expiredLeft], ["canceled", 5000, 0]);
    assert.equal(await getBalance(uid), 0);
    assert.deepEqual(await listPaidLots(uid), []);
  });

  test("회원의 앱 환불 신청은 쓸 수 있는 충전분만 받고, 만료분은 수량만 알려 메일 신청으로 안내한다", async () => {
    const { order, uid } = await charge();
    await spendPoints(uid, 2000, "image", "이미지 생성", { onlyKind: "paid" });
    await db.update(pointLots).set({ expiresAt: new Date(Date.now() - 1000) }).where(and(eq(pointLots.userId, uid), eq(pointLots.kind, "paid")));
    const preview = await previewRefundRequest(uid, order.id);
    assert.deepEqual([preview.terms.crownsLeft, preview.terms.expiredLeft, preview.terms.blocked], [0, 3000, null]);
    await assert.rejects(createRefundRequest(uid, { orderId: order.id, crowns: 3000, reason: "만료분 환불", expectedAmount: 2700 }), /남은 충전 크라운이 없어요/);
  });

  test("쓸 수 있는 충전 크라운은 만료분 기준으로 환불하지 않는다", async () => {
    const { order } = await charge();
    const details = (await orderRefundDetails(order.id))!;
    assert.deepEqual([details.terms.crownsLeft, details.terms.expiredLeft], [5000, 0]);
    assert.match(String(quoteRefund(details.terms, "expired", 5000)), /만료분이 없어요/);
    const forged: SubmitRefund = {
      id: randomUUID(),
      orderId: order.id,
      mode: "expired",
      expected: { amount: 4500, fee: 500, crowns: 5000, bonus: 250 },
      reason: "만료 전 요청",
      previousAmount: 0,
      unusedPassConfirmed: false,
      external: false,
    };
    await assert.rejects(submitOrderRefund(forged, admin), /만료분이 없어요/);
  });

  test("만료분은 잔액과 원장을 건드리지 않고 빼고 되돌리며, 모자라거나 소멸한 만료분은 뺄 수 없다", async () => {
    const { order, uid } = await charge();
    await spendPoints(uid, 2000, "image", "이미지 생성", { onlyKind: "paid" });
    const lot = await paidLot(uid);
    await expireFor(uid, lot.expiresAt!);
    const rows = (await ledger(uid)).length;
    const adjust = (take: number, restore: boolean) => db.transaction((tx) => adjustRefundLots(tx, order, [{ id: lot.id, kind: "paid", take, expired: true }], restore));

    await adjust(1000, false);
    assert.deepEqual([(await paidLot(uid)).expiredRemaining, (await paidLot(uid)).remaining, await getBalance(uid)], [2000, 0, 250]);
    await assert.rejects(adjust(2001, false), /충전 내역이 달라졌어요/);
    // 결제사가 거절하면 만료분으로 되돌린다.
    await adjust(1000, true);
    assert.deepEqual([(await paidLot(uid)).expiredRemaining, await getBalance(uid)], [3000, 250]);
    assert.equal((await ledger(uid)).length, rows);

    await db.update(pointLots).set({ lapsedAt: new Date() }).where(eq(pointLots.id, lot.id));
    await assert.rejects(adjust(1, false), /충전 내역이 달라졌어요/);
    assert.equal((await orderRefundDetails(order.id))!.terms.expiredLeft, 0);
  });
});
