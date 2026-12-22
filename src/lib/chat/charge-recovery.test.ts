import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, test } from "node:test";
import { and, eq, sql } from "drizzle-orm";
import { migrate } from "drizzle-orm/pglite/migrator";
import { closeDb, db, getDb } from "@/db";
import {
  characters, chatChargeReservations, chatGenerations, chatRooms, creatorEarnings, lotEntries, messages,
  orderRefunds, orders, pointLots, pointTransactions, starTransactions, user,
} from "@/db/schema";
import { creatorStats, settleCreatorEarnings } from "@/lib/creator";
import { completeFirstPayReturn, createOrder } from "@/lib/payments";
import { getBalance, grantPoints, kstDay, shiftDay } from "@/lib/points";
import { finishGeneration, prepareChatSettlement, recoverChatCharges, reserveChatCharge } from "./charge-recovery";
import { claimGeneration, expireStaleGenerations, getGeneration, pruneGenerations, releaseGeneration, replayGeneration } from "./generation";
import { settleReplyCharge } from "./reply-charge";

delete process.env.DATABASE_URL;
process.env.PGLITE_DIR = "memory://";
before(async () => {
  await migrate(getDb() as Parameters<typeof migrate>[0], { migrationsFolder: "./drizzle" });
});
after(() => closeDb());

async function fixture(paid = 1000) {
  const userId = randomUUID();
  const maker = randomUUID();
  const buyer = { id: userId, name: "독자", email: userId + "@example.invalid", role: "user" };
  await db.insert(user).values([
    buyer,
    { id: maker, name: "제작자", email: maker + "@example.invalid", creatorGrade: "sprout", foundingStatus: "active", foundingCohort: 1 },
  ]);
  const [work] = await db.insert(characters).values({
    creatorId: maker, name: "테스트 작품", status: "published", visibility: "public", publishedAt: new Date(),
  }).returning();
  if (paid) await grantPoints(userId, paid, "charge");
  const [room] = await db.insert(chatRooms).values({ userId, characterId: work.id }).returning();
  return { buyer, maker, userId, characterId: work.id, roomId: room.id };
}

type Fixture = Awaited<ReturnType<typeof fixture>>;
async function claim(f: Fixture, opts: { id?: string; regenerate?: string } = {}) {
  const generationId = opts.id ?? randomUUID();
  const messageId = opts.regenerate ?? randomUUID();
  const { roomId, userId, characterId } = f;
  assert.ok((await claimGeneration({ id: generationId, roomId, messageId, kind: opts.regenerate ? "regenerate" : "submit", withImage: false })).ok);
  return { roomId, userId, characterId, generationId, messageId, total: 60, label: "대화", bonusOnly: false };
}

async function reserve(f: Fixture, opts: { id?: string; regenerate?: string; total?: number } = {}) {
  const input = await claim(f, opts);
  const charge = await reserveChatCharge({ ...input, total: opts.total ?? input.total });
  return { ...input, ...charge };
}

type Charge = Awaited<ReturnType<typeof reserve>>;
const fail = (charge: Charge) => finishGeneration(charge, { status: "failed", text: "" });
const age = (charge: Charge) => db.update(chatGenerations).set({ createdAt: sql`now() - interval '2 days'` })
  .where(eq(chatGenerations.id, charge.generationId));
const ledger = (userId: string) => db.select().from(pointTransactions).where(eq(pointTransactions.userId, userId));
const lots = (userId: string) => db.select().from(pointLots).where(eq(pointLots.userId, userId)).orderBy(pointLots.id);
const pending = () => db.select().from(chatChargeReservations);

/** 2배(길이 고정가 24)로 보낸 답변. partial은 1,000자를 넘기고 잘린 답변이다 */
const LONG = 84;
function answer(charge: Charge, mode: "short" | "long" | "cut" | "partial" | "rollback" = "short") {
  const long = mode === "long" || mode === "partial" || mode === "rollback";
  const text = long ? "가".repeat(3360) : "응답";
  return finishGeneration(charge, { status: "done", text }, async (tx, prepaid) => {
    const reply = await settleReplyCharge(tx, {
      userId: charge.userId, characterId: charge.characterId, prepaid, text,
      modelId: "gemini-3-8-flash", fixed: { length: long ? LONG - 60 : 0, thinking: 0 },
      usage: { outputTokens: long ? 2016 : 10, reasoningTokens: 0 },
      truncated: mode === "cut" || mode === "partial" || mode === "rollback", label: "대화",
    });
    await tx.insert(messages).values({
      id: charge.messageId, roomId: charge.roomId, role: "assistant", content: text, cost: reply.cost, paidCost: reply.paid,
    });
    if (mode === "rollback") throw new Error("저장 중단");
    return reply.receipt;
  });
}

test("선차감 직후 서버 중단, 방 조회·정기 복구·늦은 실패가 겹쳐도 지갑 1,000과 적립 0", async () => {
  const f = await fixture();
  const charge = await reserve(f);
  assert.equal(charge.balance, 940);
  await age(charge);
  await Promise.all([expireStaleGenerations(f.roomId), recoverChatCharges(), fail(charge)]);
  const row = await getGeneration(f.roomId, charge.generationId);
  assert.deepEqual([row?.status, row?.refunded], ["failed", true]);
  assert.equal(await answer(charge), null);
  assert.equal(await getBalance(f.userId), 1000);
  const txs = (await ledger(f.userId)).filter(t => t.chatChargeId === charge.chargeId);
  assert.deepEqual(txs.map(t => t.amount).sort((a, b) => a - b), [-60, 60]);
  const original = txs.find(t => t.type === "chat")!;
  assert.ok(txs.every(t => t.chatChargedAt?.getTime() === original.createdAt.getTime()));
  const day = kstDay(original.createdAt);
  await settleCreatorEarnings(day);
  await settleCreatorEarnings(day);
  const [maker] = await db.select().from(user).where(eq(user.id, f.maker));
  assert.equal(maker.stars, 0);
  assert.deepEqual(await db.select().from(starTransactions).where(eq(starTransactions.userId, f.maker)), []);
  await pruneGenerations();
  assert.equal(await getGeneration(f.roomId, charge.generationId), null);
  assert.equal(await fail(charge), null);
  assert.deepEqual(await pending(), []);
});

test("중복 차감, 잔액 부족, 예약 쓰기 실패는 차감 전 상태를 보존한다", async () => {
  const f = await fixture();
  const input = await claim(f);
  await assert.rejects(reserveChatCharge({ ...input, total: 1001 }), /부족/);
  await db.execute(sql`alter table chat_charge_reservations add constraint reject_reservation check (false)`);
  await assert.rejects(reserveChatCharge(input));
  await db.execute(sql`alter table chat_charge_reservations drop constraint reject_reservation`);
  assert.equal(await getBalance(f.userId), 1000);
  assert.equal((await ledger(f.userId)).length, 1);
  assert.equal((await getGeneration(f.roomId, input.generationId))?.chargeId, null);
  const charge = await reserveChatCharge(input);
  await assert.rejects(reserveChatCharge(input), /이미/);
  await releaseGeneration(input.generationId, input.roomId);
  assert.equal((await getGeneration(f.roomId, input.generationId))?.chargeId, charge.chargeId);
  assert.equal(await getBalance(f.userId), 940);
  await finishGeneration(charge, { status: "failed", text: "" });
});

test("복구 중 원장 쓰기 오류는 지갑·묶음·예약을 되돌리고 정산을 막는다. 만료 정리를 재시도할 수 있다", async () => {
  const f = await fixture(970);
  await grantPoints(f.userId, 10, "event");
  await grantPoints(f.userId, 20, "admin", "개발용", { kind: "dev" });
  const original = await lots(f.userId);
  const charge = await reserve(f);
  const spent = await lots(f.userId);
  const day = kstDay();
  await age(charge);
  await db.execute(sql`alter table point_transactions add constraint reject_refund check (type <> 'refund') not valid`);
  await assert.rejects(settleCreatorEarnings(day));
  await db.execute(sql`alter table point_transactions drop constraint reject_refund`);
  assert.deepEqual(await lots(f.userId), spent);
  assert.equal(await getBalance(f.userId), 940);
  assert.equal((await pending()).length, 1);
  assert.equal((await getGeneration(f.roomId, charge.generationId))?.refunded, false);
  assert.deepEqual(await db.select().from(creatorEarnings).where(eq(creatorEarnings.characterId, f.characterId)), []);
  assert.equal(await expireStaleGenerations(f.roomId), 1);
  assert.equal(await expireStaleGenerations(f.roomId), 0);
  assert.deepEqual(await lots(f.userId), original);
  assert.equal(await getBalance(f.userId), 1000);
  const [refund] = (await ledger(f.userId)).filter(t => t.type === "refund");
  assert.deepEqual([refund.amount, refund.bonusAmount], [60, 30]);
});

test("만료 정리와 정상 저장이 겹쳐도 답변과 차감이 함께 남거나 함께 취소된다", async () => {
  const f = await fixture();
  const charge = await reserve(f, { total: LONG });
  await age(charge);
  await Promise.all([answer(charge, "long"), recoverChatCharges(), expireStaleGenerations(f.roomId)]);
  const replies = await db.select().from(messages).where(eq(messages.roomId, f.roomId));
  const txs = (await ledger(f.userId)).filter(t => t.chatChargeId === charge.chargeId);
  const saved = replies.length === 1;
  assert.deepEqual(txs.map(t => t.amount).sort((a, b) => a - b), saved ? [-LONG] : [-LONG, LONG]);
  assert.equal(await getBalance(f.userId), saved ? 1000 - LONG : 1000);
  assert.equal((await getGeneration(f.roomId, charge.generationId))?.status, saved ? "done" : "failed");
  assert.equal(await fail(charge), null);
  assert.deepEqual(await pending(), []);
});

test("이어보기 복구는 원래 유효기간이 지난 유료 몫을 만료분으로 남기고 실제 잔액을 보낸다", async () => {
  const f = await fixture(60);
  const charge = await reserve(f);
  await db.update(pointLots).set({ expiresAt: new Date(Date.now() - 1000) }).where(eq(pointLots.userId, f.userId));
  await age(charge);
  const row = await getGeneration(f.roomId, charge.generationId);
  assert.ok(row);
  const chunks = [];
  const stream = replayGeneration(row, { pollMs: 1, readBalance: () => getBalance(f.userId) });
  const reader = stream.getReader();
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
  }
  assert.deepEqual(chunks.at(-2), { type: "data-balance", data: 0, transient: true });
  assert.equal(chunks.at(-1)?.type, "error");
  const [lot] = await lots(f.userId);
  assert.deepEqual([lot.remaining, lot.expiredRemaining, await getBalance(f.userId)], [0, 60, 0]);
  assert.equal(await fail(charge), null);
});

test("방이 삭제되고 생성 ID를 다시 써도 같은 시각·같은 금액의 다른 원장을 건드리지 않는다", async () => {
  const f = await fixture();
  const gone = await reserve(f);
  await db.delete(chatRooms).where(eq(chatRooms.id, f.roomId));
  const [room] = await db.insert(chatRooms).values({ userId: f.userId, characterId: f.characterId }).returning();
  const active = await reserve({ ...f, roomId: room.id }, { id: gone.generationId });
  const at = new Date("2026-11-30T23:59:52+09:00");
  await db.update(pointTransactions).set({ createdAt: at, chatChargedAt: at })
    .where(and(eq(pointTransactions.userId, f.userId), eq(pointTransactions.type, "chat")));
  assert.equal(await recoverChatCharges({ userId: f.userId }), 1);
  assert.equal(await getBalance(f.userId), 940);
  assert.equal(await fail(gone), null);
  assert.equal((await getGeneration(active.roomId, active.generationId))?.status, "streaming");
  await prepareChatSettlement(at);
  await assert.rejects(prepareChatSettlement(new Date(+at + 1)), /확정/);
  await answer(active);
  assert.deepEqual((await ledger(f.userId)).filter(t => t.type === "refund").map(t => t.chatChargeId), [gone.chargeId]);
  assert.equal(await fail(active), null);
});

test("구버전이 실패로 표시한 새 예약은 복구하지만 연결 없는 생성은 추측으로 돌려주지 않는다", async () => {
  const f = await fixture();
  const charge = await reserve(f);
  await age(charge);
  await db.update(chatGenerations).set({ status: "failed" }).where(eq(chatGenerations.id, charge.generationId));
  await pruneGenerations();
  assert.equal(await getBalance(f.userId), 1000);
  const old = await claim(f);
  await db.update(chatGenerations).set({ createdAt: sql`now() - interval '8 minutes'` }).where(eq(chatGenerations.id, old.generationId));
  assert.equal(await expireStaleGenerations(f.roomId), 1);
  assert.equal((await getGeneration(f.roomId, old.generationId))?.refunded, false);
  assert.equal((await ledger(f.userId)).filter(t => t.type === "refund").length, 1);
});

test("저장 실패로 부분 환불까지 롤백되면 선차감 전액을 복구하고, 잘림 환불은 저장과 함께 한 번 확정한다", async () => {
  const f = await fixture();
  const first = await reserve(f, { total: LONG });
  await assert.rejects(answer(first, "rollback"), /저장 중단/);
  assert.equal(await getBalance(f.userId), 1000 - LONG);
  assert.equal((await pending()).length, 1);
  await fail(first);
  const cut = await reserve(f);
  assert.equal((await answer(cut, "cut"))?.refunded, true);
  assert.equal((await getGeneration(cut.roomId, cut.generationId))?.refunded, true);
  assert.equal(await fail(cut), null);
  await age(cut);
  await pruneGenerations();
  assert.equal(await fail(cut), null);
  assert.equal(await getBalance(f.userId), 1000);
  assert.deepEqual((await ledger(f.userId)).filter(t => t.chatChargeId).map(t => t.amount).sort((a, b) => a - b), [-LONG, -60, 60, LONG]);
  assert.deepEqual((await db.select().from(messages).where(eq(messages.roomId, f.roomId))).map(m => m.cost), [0]);
});

test("같은 답변 재생성은 새 선차감만 환불하고, 0원 답변은 예약 없이 끝난 뒤에도 차감하지 않는다", async () => {
  const f = await fixture();
  const first = await reserve(f);
  await answer(first);
  const again = await reserve(f, { regenerate: first.messageId });
  await age(again);
  await recoverChatCharges();
  assert.equal(await fail(first), null);
  assert.equal(await getBalance(f.userId), 940);
  const free = await reserve(f, { total: 0 });
  assert.equal(free.chargeId, null);
  assert.equal((await fail(free))?.refunded, false);
  const pass = await reserve(f, { total: 0 });
  assert.deepEqual(await pending(), []);
  await answer(pass);
  assert.equal(await getBalance(f.userId), 940);
  assert.equal((await ledger(f.userId)).filter(t => t.type === "length").length, 0);
});

test("결제 환불 보류·회수 상태의 묶음은 사용 취소 기록만 남기고 다시 쓸 수 없게 한다", async () => {
  for (const status of ["paid", "canceled"]) {
    const f = await fixture(0);
    const orderId = randomUUID();
    await db.insert(orders).values({
      id: orderId, status, productId: "drip-1000", kind: "charge", amount: 1000, userId: f.userId,
      orderName: "가상 충전", provider: "firstpay", refundedAmount: status === "paid" ? 0 : 1000,
    });
    await grantPoints(f.userId, 60, "charge", "가상 충전", { orderId });
    const charge = await reserve(f);
    if (status === "paid") {
      await db.insert(orderRefunds).values({
        id: randomUUID(), orderId, reason: "보류", mode: "service_error", status: "pending", amount: 1000,
        previousAmount: 0, fee: 0, lots: [],
      });
    }
    await age(charge);
    await recoverChatCharges();
    await fail(charge);
    const held = await db.select().from(orderRefunds).where(eq(orderRefunds.orderId, orderId));
    assert.deepEqual(held.flatMap(row => row.lots.filter(l => l.late).map(l => l.take)), status === "paid" ? [60] : []);
    assert.equal(await getBalance(f.userId), 0);
    const txs = await ledger(f.userId);
    assert.equal(txs.reduce((s, t) => s + t.amount, 0), 0);
    assert.deepEqual(txs.filter(t => t.type === "refund").map(t => t.chatChargeId), [charge.chargeId]);
  }
});

test("모의 결제 승인 콜백 2회, 기본 4회·2배 1회·당일 실패 뒤 정산 재실행도 9플로린 한 번", async t => {
  const f = await fixture(0);
  process.env.FIRSTPAY_MX_ID = "local-fixture";
  process.env.FIRSTPAY_PASS_KEY = "local-fixture-only";
  process.env.FIRSTPAY_ENV = "product";
  const approvalUrl = "https://pay.firstpay.co.kr/approval";
  const approval = t.mock.method(globalThis, "fetch", async (url: string, opts: RequestInit) => {
    assert.equal(String(url), approvalUrl);
    return Response.json({ code: "200", data: {
      replyCode: "0000", tid: "test-only", mxIssueNo: JSON.parse(String(opts.body)).mxIssueNo, amount: 5000,
    } });
  });
  const order = await createOrder(f.buyer, "charge", "drip-5000", "firstpay");
  for (let i = 0; i < 2; i++) {
    assert.ok((await completeFirstPayReturn({
      mxId: "local-fixture", mxIssueNo: order.id, amount: "5000", code: "0000", message: "", fdTid: "test-only", approvalUrl,
    })).ok);
  }
  assert.equal(approval.mock.callCount(), 1);
  assert.equal(await getBalance(f.userId), 5250);
  for (let i = 0; i < 4; i++) await answer(await reserve(f));
  const long = await reserve(f, { total: LONG });
  assert.equal((await answer(long, "long"))?.receipt?.output, 24);
  assert.equal(await answer(long, "long"), null);
  await fail(await reserve(f));
  assert.equal(await getBalance(f.userId), 5250 - 240 - LONG);
  const day = kstDay();
  for (const d of [shiftDay(day, -1), day, day]) await settleCreatorEarnings(d);
  const [row] = await db.select().from(creatorEarnings).where(eq(creatorEarnings.characterId, f.characterId));
  assert.deepEqual([row.paidSpent, row.bonusSpent, row.rateBp, row.stars], [74, 250, 1300, 9]);
  assert.deepEqual((await db.select().from(starTransactions).where(eq(starTransactions.userId, f.maker))).map(t => t.amount), [9]);
});

test("길게 쓰고 잘린 답변은 길이 몫만 돌려주고, 묶음 원장·정산·유료 대화 수가 남은 금액과 맞는다", async () => {
  const f = await fixture(50);
  await grantPoints(f.userId, 40, "event");
  const charge = await reserve(f, { total: LONG });
  assert.equal(charge.balance, 6);
  const done = await answer(charge, "partial");
  assert.deepEqual([done?.refunded, done?.receipt?.returned, done?.receipt?.refunded, done?.receipt?.balance], [false, 24, 0, 30]);
  assert.equal(await fail(charge), null);
  await age(charge);
  assert.equal(await recoverChatCharges(), 0);
  assert.equal(await getBalance(f.userId), 30);
  // 보너스 40 + 유료 44를 보류했다가 유료 24를 돌려주고 나머지를 확정한다. 묶음마다 보류는 0으로 끝난다.
  const rows = await db.select({
    lot: lotEntries.lotRef, held: sql<number>`sum(${lotEntries.held})::int`, usage: sql<number>`sum(${lotEntries.usage})::int`, low: sql<number>`min(${lotEntries.usage})::int`,
  }).from(lotEntries).where(eq(lotEntries.charge, charge.chargeId!)).groupBy(lotEntries.lotRef);
  assert.deepEqual(rows.map(r => [r.held, r.usage, r.low]).sort((a, b) => a[1] - b[1]), [[0, 20, 0], [0, 40, 0]]);
  assert.deepEqual((await db.select().from(messages).where(eq(messages.roomId, f.roomId))).map(m => [m.cost, m.paidCost]), [[60, 20]]);
  await settleCreatorEarnings(kstDay());
  const [row] = await db.select().from(creatorEarnings).where(eq(creatorEarnings.characterId, f.characterId));
  assert.deepEqual([row.paidSpent, row.bonusSpent, row.chats], [20, 40, 1]);
  assert.equal((await creatorStats(f.maker)).paidChats, 1);
});
