import { currentRoomMode, ordinaryRoom } from "@/lib/chat/room-mode";
import { messageCost } from "@/lib/chat/pricing";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { registerHooks } from "node:module";
import { after, before, test } from "node:test";
import { and, eq, sql } from "drizzle-orm";
import { migrate } from "drizzle-orm/pglite/migrator";
import { nanoid } from "nanoid";
import nextServer from "next/server";
import { closeDb, db, getDb } from "@/db";
import { aiUsage, characters, chatGenerations, chatRooms, creatorEarnings, creatorGrants, pointTransactions, starTransactions, user } from "@/db/schema";
import { finishGeneration, reserveChatCharge } from "@/lib/chat/charge-recovery";
import { recordUsage } from "@/lib/ai/usage";
import { claimGeneration } from "@/lib/chat/generation";
import { settleReplyCharge } from "@/lib/chat/reply-charge";
import { creatorStats, settleCreatorEarnings } from "@/lib/creator";
import { settleCreatorGrants } from "@/lib/creator-grants";
import { getBalance, grantPoints, kstDay } from "@/lib/points";
import { setSetting } from "@/lib/settings";

process.env.PGLITE_DIR = "memory://";
delete process.env.DATABASE_URL;

before(async () => {
  await migrate(getDb() as Parameters<typeof migrate>[0], { migrationsFolder: "./drizzle" });
});
after(() => closeDb());

const lastDay = "2026-11-30";
const nextDay = "2026-12-01";
const beforeMidnight = new Date(lastDay + "T23:59:52+09:00");
const afterMidnight = new Date(nextDay + "T00:00:05+09:00");

async function newUser(patch: Partial<typeof user.$inferInsert> = {}) {
  const id = nanoid();
  await db.insert(user).values({ id, name: "테스터", email: `${id}@example.invalid`, ...patch });
  return id;
}

async function fixture(patch: Partial<typeof characters.$inferInsert> = {}) {
  const creatorId = await newUser({ creatorGrade: "sprout", foundingStatus: "active", foundingCohort: 1 });
  const [work] = await db.insert(characters).values({
    creatorId, name: "테스트 작품", status: "published", visibility: "public", publishedAt: new Date("2026-11-01T00:00:00+09:00"), ...patch,
  }).returning({ id: characters.id });
  return { creatorId, characterId: work.id, userId: await newUser() };
}

// 실제 대화 경로를 호출하고 메모리 DB의 거래 시각만 경계 양쪽에 배치한다. 후속 거래의 원거래 연결은 직접 만들지 않는다.
async function reserve(userId: string, characterId: string, at = beforeMidnight, total = 60) {
  const [room] = await db.insert(chatRooms).values({ userId, characterId }).returning({ id: chatRooms.id });
  const generationId = nanoid();
  const roomId = room.id;
  assert.ok((await claimGeneration({ id: generationId, roomId, messageId: nanoid(), kind: "submit", withImage: false })).ok);
  const charge = await reserveChatCharge({ generationId, roomId, userId, characterId, total, label: "대화", bonusOnly: false });
  const { chargeId } = charge;
  assert.ok(chargeId);
  await db.update(pointTransactions).set({ createdAt: at, chatChargedAt: at }).where(eq(pointTransactions.id, chargeId));
  return { ...charge, chargeId, characterId };
}

async function moveFollowUp(chargeId: string, type: "refund") {
  const rows = await db.update(pointTransactions).set({ createdAt: afterMidnight })
    .where(and(eq(pointTransactions.chatChargeId, chargeId), eq(pointTransactions.type, type)))
    .returning({ at: pointTransactions.chatChargedAt });
  assert.deepEqual(rows, [{ at: beforeMidnight }]);
}

async function reply(charge: Awaited<ReturnType<typeof reserve>>, kind: "truncated" | "partial" | "basic") {
  const text = kind === "partial" ? "가".repeat(3360) : "짧은 답변";
  return finishGeneration(charge, { status: "done", text }, async (tx, prepaid) => {
    const result = await settleReplyCharge(tx, {
      userId: charge.userId, characterId: charge.characterId, modelId: "gemini-3-8-flash",
      fixed: { length: prepaid.total - 60, thinking: 0 }, usage: { outputTokens: kind === "partial" ? 2016 : 8, reasoningTokens: 0 },
      text, truncated: kind !== "basic", prepaid, label: "대화",
    });
    return result.receipt;
  });
}

// tsx에는 Next 요청 문맥과 서버용 navigation 별칭이 없다. 조회 함수와 DB는 그대로 사용한다.
async function creatorQueries() {
  const hooks = registerHooks({
    resolve(id, context, next) {
      return next(id === "next/navigation" ? "next/dist/client/components/navigation.react-server" : id, context);
    },
  });
  try {
    return await import("@/lib/queries/creator");
  } finally {
    hooks.deregister();
  }
}

test("월말 23:59:52 선차감을 다음 달 00:00:05 전액 환불하면 양일 수익은 0이다", async () => {
  const { creatorId, characterId, userId } = await fixture();
  await grantPoints(userId, 1000, "charge");
  const charge = await reserve(userId, characterId);
  assert.equal(charge.balance, 940);
  assert.ok((await finishGeneration(charge, { status: "failed", text: "" }))?.refunded);
  await moveFollowUp(charge.chargeId, "refund");

  await settleCreatorEarnings(lastDay);
  await settleCreatorEarnings(nextDay);

  assert.equal(await getBalance(userId), 1000);
  const ledger = await db.select().from(pointTransactions).where(eq(pointTransactions.chatChargeId, charge.chargeId)).orderBy(pointTransactions.createdAt);
  assert.deepEqual(ledger.map((tx) => [tx.type, tx.amount, tx.createdAt]), [["chat", -60, beforeMidnight], ["refund", 60, afterMidnight]]);
  const [creator] = await db.select().from(user).where(eq(user.id, creatorId));
  assert.equal(creator.stars, 0);
  assert.deepEqual(await db.select().from(starTransactions).where(eq(starTransactions.userId, creatorId)), []);
  const earnings = await db.select().from(creatorEarnings).where(eq(creatorEarnings.characterId, characterId));
  assert.deepEqual(earnings.map((e) => [e.day, e.paidSpent, e.bonusSpent, e.stars]), [[lastDay, 0, 0, 0]]);
});

test("미완료 선차감은 실적과 정산에 넣지 않고 만료 뒤 다시 정산하면 한 번만 복구한다", async () => {
  const { creatorId, characterId, userId } = await fixture();
  await grantPoints(userId, 1000, "charge");
  const charge = await reserve(userId, characterId);
  await assert.rejects(settleCreatorEarnings(lastDay), /확정/);
  assert.deepEqual(await db.select().from(creatorEarnings).where(eq(creatorEarnings.characterId, characterId)), []);
  const inProgress = await creatorStats(creatorId);
  await db.update(chatGenerations).set({ createdAt: sql`now() - interval '7 minutes'` }).where(eq(chatGenerations.id, charge.generationId));
  for (const day of [lastDay, lastDay, nextDay]) await settleCreatorEarnings(day);
  assert.equal(await getBalance(userId), 1000);
  const [entry] = await db.select().from(creatorEarnings).where(eq(creatorEarnings.characterId, characterId));
  assert.deepEqual([entry.paidSpent, entry.bonusSpent, entry.stars], [0, 0, 0]);
  assert.equal(inProgress.paidChats, 0);
});

test("같은 이용자가 같은 시각에 60씩 두 번 차감해 한 건만 환불하면 정상분을 작품별로 합쳐 한 번만 버림한다", async () => {
  const { creatorId, characterId, userId } = await fixture();
  const other = await newUser();
  await grantPoints(userId, 120, "charge");
  await grantPoints(other, 60, "charge");
  const first = await reserve(userId, characterId);
  const second = await reserve(userId, characterId);
  await reply(second, "basic");
  await finishGeneration(first, { status: "failed", text: "" });
  await moveFollowUp(first.chargeId, "refund");
  await reply(await reserve(other, characterId), "basic");
  for (const day of [nextDay, lastDay, lastDay]) await settleCreatorEarnings(day);

  assert.equal(await getBalance(userId), 60);
  assert.equal((await creatorStats(creatorId)).paidChats, 2);
  const entries = await db.select().from(creatorEarnings).where(eq(creatorEarnings.characterId, characterId));
  // 120 × 13% = 15.6. 이용자별로 따로 버리면 7 + 7로 줄어든다.
  assert.deepEqual(entries.map((e) => [e.day, e.paidSpent, e.stars]), [[lastDay, 120, 15]]);
  const txs = await db.select().from(starTransactions).where(eq(starTransactions.userId, creatorId));
  assert.deepEqual(txs.map((tx) => tx.amount), [15]);
});

test("기존 원장은 거래일과 확정 명세를 보존하고 한 이용자의 초과 환불로 다른 이용자의 수익을 깎지 않는다", async () => {
  const { creatorId, characterId, userId } = await fixture();
  const other = await newUser();
  const original = { characterId, userId, balanceAfter: 0 };
  await db.insert(pointTransactions).values([
    { ...original, type: "chat", amount: -60, createdAt: beforeMidnight },
    { ...original, type: "refund", amount: 60, createdAt: afterMidnight },
    { ...original, userId: other, type: "chat", amount: -60, createdAt: afterMidnight },
    { ...original, userId: creatorId, type: "chat", amount: -60, createdAt: afterMidnight },
  ]);
  const fixed = { day: lastDay, creatorId, characterId, paidSpent: 60, stars: 6, chats: 1, rateBp: 1000 };
  await db.insert(creatorEarnings).values(fixed);
  for (const day of [nextDay, lastDay, nextDay]) await settleCreatorEarnings(day);

  const rows = await db.select().from(creatorEarnings).where(eq(creatorEarnings.characterId, characterId)).orderBy(creatorEarnings.day);
  assert.deepEqual(rows.map((e) => [e.day, e.paidSpent, e.rateBp, e.stars, e.chats]), [
    [lastDay, 60, 1000, 6, 1],
    [nextDay, 60, 1300, 7, 1],
  ]);
  const txs = await db.select().from(starTransactions).where(eq(starTransactions.userId, creatorId));
  assert.deepEqual(txs.map((tx) => tx.amount), [7]);
});

test("첫 공개 14일 마지막 유료 대화가 기한 뒤에 환불되면 지원금과 등급 실적에서 빠진다", async () => {
  const { creatorId, characterId, userId } = await fixture({ publishedAt: new Date("2026-11-17T00:00:00+09:00") });
  const fans = await Promise.all(Array.from({ length: 9 }, () => newUser()));
  const base = { characterId, type: "chat", amount: -60, createdAt: beforeMidnight, balanceAfter: 0 };
  await db.insert(pointTransactions).values(Array.from({ length: 299 }, (_, i) => ({ ...base, userId: fans[i % fans.length] })));
  await grantPoints(userId, 60, "charge");
  const charge = await reserve(userId, characterId);
  await setSetting("firstPublishGrantFrom", "2026-11-17");
  await setSetting("firstPublishGrantUntil", "2026-11-17");
  const now = new Date("2026-12-01T09:00:00+09:00");
  assert.equal((await settleCreatorGrants(now))?.granted, 0, "미확정 선차감은 지원금 조건에 포함하지 않는다");
  await finishGeneration(charge, { status: "failed", text: "" });
  await moveFollowUp(charge.chargeId, "refund");
  assert.equal((await creatorStats(creatorId)).paidChats, 299);
  assert.equal((await settleCreatorGrants(now))?.granted, 0);
  await db.insert(pointTransactions).values({ ...base, userId, createdAt: new Date("2026-12-01T00:00:00+09:00") });
  assert.equal((await settleCreatorGrants(now))?.granted, 1, "기존 14일 종료 시각은 포함한다");
  assert.equal((await settleCreatorGrants(now))?.granted, 0);
});

test("성과 지원금 60일 마지막 선차감에 연결된 환불은 빼고 정액제 전의 출력 추가 차감은 더한다", async () => {
  const publishedAt = new Date("2026-10-02T00:00:00+09:00");
  const refunded = await fixture({ publishedAt });
  const extra = await fixture({ publishedAt });
  for (const { characterId, creatorId, userId } of [refunded, extra]) {
    await db.insert(creatorGrants).values({ characterId, creatorId, kind: "first", stars: 20_000 });
    const base = { characterId, userId, type: "chat", balanceAfter: 0, createdAt: beforeMidnight };
    const chat = { ...base, chatChargeId: randomUUID(), chatChargedAt: beforeMidnight };
    const failed = characterId === refunded.characterId;
    await db.insert(pointTransactions).values([
      { ...base, amount: failed ? -499_940 : -499_908 },
      { ...chat, id: chat.chatChargeId, amount: -60 },
      { ...chat, type: failed ? "refund" : "length", amount: failed ? 60 : -32, createdAt: afterMidnight },
    ]);
  }
  await setSetting("firstPublishGrantFrom", "2026-10-02");
  await setSetting("firstPublishGrantUntil", "2026-10-02");
  const now = new Date("2026-12-01T09:00:00+09:00");
  await settleCreatorGrants(now);
  await settleCreatorGrants(now);
  const rows = await db.select().from(creatorGrants).where(eq(creatorGrants.kind, "perf_1"));
  assert.deepEqual(rows.map((r) => [r.characterId, r.stars]), [[extra.characterId, 50_000]]);
});

test("보너스로 기본 값을 내고 유료로 낸 길이 몫을 모두 돌려받은 대화는 유료 대화로 세지 않는다", async () => {
  const { creatorId, characterId, userId } = await fixture();
  await grantPoints(userId, 60, "event");
  await grantPoints(userId, 1000, "charge");
  // 84 = 보너스 60 + 유료 24. 잘려서 길이 몫 24를 돌려주면 남은 사용분은 보너스뿐이다.
  const cut = await reserve(userId, characterId, beforeMidnight, 84);
  assert.equal((await creatorStats(creatorId)).paidChats, 0);
  assert.equal((await reply(cut, "partial"))?.receipt?.returned, 24);
  assert.equal(await getBalance(userId), 1000);
  assert.equal((await creatorStats(creatorId)).paidChats, 0);
  // 유료가 남은 대화는 그대로 센다: 84 = 유료 84, 길이 몫 24만 돌려준다.
  const kept = await reserve(userId, characterId, beforeMidnight, 84);
  assert.equal((await reply(kept, "partial"))?.receipt?.returned, 24);
  assert.equal((await creatorStats(creatorId)).paidChats, 1);
});

test("잘림 전액·부분 환불은 선차감 월에 합산하고 다음 달 같은 작품의 정상 대화와 분리한다", async (t) => {
  const { creatorId, characterId, userId } = await fixture({ isExclusive: true });
  const other = await newUser();
  await grantPoints(userId, 980, "charge");
  await grantPoints(userId, 20, "event");
  await grantPoints(other, 1000, "charge");

  const cut = await reserve(userId, characterId);
  assert.ok((await reply(cut, "truncated"))?.refunded);
  await moveFollowUp(cut.chargeId, "refund");
  assert.equal(await getBalance(userId), 1000);

  // 2배(84)로 받아 길게 쓰다 잘린 답변: 길이 몫 24만 돌려주고 대화는 남는다.
  const success = await reserve(other, characterId, beforeMidnight, 84);
  assert.equal((await reply(success, "partial"))?.receipt?.returned, 24);
  await moveFollowUp(success.chargeId, "refund");
  const midnight = new Date(nextDay + "T00:00:00+09:00");
  await grantPoints(other, 20, "event");
  const december = await reserve(other, characterId, midnight);
  // 정각의 미완료 거래는 전날 정산을 막지 않는다.
  await settleCreatorEarnings(lastDay);
  assert.equal((await reply(december, "basic"))?.receipt?.base, 60);
  for (const day of [nextDay, lastDay, nextDay]) await settleCreatorEarnings(day);

  const entries = await db.select().from(creatorEarnings).where(eq(creatorEarnings.characterId, characterId)).orderBy(creatorEarnings.day);
  // 11월은 신작 가산 마지막 날(24%), 12월은 19%. 길이 몫만 돌려받은 대화는 유료 대화로 센다.
  assert.deepEqual(entries.map((e) => [e.day, e.paidSpent, e.bonusSpent, e.rateBp, e.stars, e.chats]), [
    [lastDay, 60, 0, 2400, 14, 2],
    [nextDay, 40, 20, 1900, 7, 1],
  ]);
  assert.equal((await creatorStats(creatorId)).paidChats, 2);

  t.mock.method(nextServer, "connection", async () => {});
  const { listIpTrackProgress, listMonthlyStatements, getEarningsSummary, listCharacterEarnings } = await creatorQueries();
  t.mock.timers.enable({ apis: ["Date"], now: afterMidnight });
  const summary = await getEarningsSummary(creatorId);
  assert.deepEqual([summary.stars, summary.yesterday, summary.month, summary.total], [21, 14, 7, 21]);
  const [work] = await listCharacterEarnings(creatorId);
  assert.deepEqual([work.total, work.yesterday, work.lastDay], [21, 14, nextDay]);
  const statements = await listMonthlyStatements(creatorId, 2);
  assert.deepEqual(statements.map((m) => [m.month, m.paidSpent, m.bonusSpent, m.chatStars]), [
    ["2026-12", 40, 20, 7],
    ["2026-11", 60, 0, 14],
  ]);
  const [dec] = await listIpTrackProgress(creatorId);
  assert.deepEqual([dec.monthPaidSpent, dec.monthChatUsers], [40, 1]);
  t.mock.timers.setTime(beforeMidnight.getTime());
  const [nov] = await listIpTrackProgress(creatorId);
  assert.deepEqual([nov.monthPaidSpent, nov.monthChatUsers], [60, 1]);
});

test("관리자 테스트방은 유료 잔액·재생성·추가 옵션과 관계없이 차감과 제작자 집계가 없고 권한에 따라 분리된다", async () => {
  const { creatorId, characterId } = await fixture();
  const userId = await newUser({ role: "admin" });
  await grantPoints(userId, 1000, "charge");
  const [normal, sandbox] = await db.insert(chatRooms).values([
    { userId, characterId }, { userId, characterId, adminTest: true },
  ]).returning();
  const visible = () => db.select({ id: chatRooms.id }).from(chatRooms)
    .where(and(eq(chatRooms.userId, userId), currentRoomMode(userId)));
  assert.deepEqual(await visible(), [{ id: sandbox.id }]);
  const fixed = messageCost({
    adminTest: sandbox.adminTest, model: { id: "test", cost: 240, tier: "premium", supportsReasoning: true },
    multiplier: 2, thinking: "high", unlimitedPass: false, noteExtended: true, memoryChunks: 30, freeReply: true,
  });
  assert.deepEqual(fixed, { base: 0, length: 0, thinking: 0, note: 0, memory: 0, total: 0, coveredByPass: false, freeReply: false });
  const roomId = sandbox.id;
  for (const kind of ["submit", "regenerate"] as const) {
    const generationId = nanoid();
    assert.ok((await claimGeneration({ id: generationId, roomId, messageId: nanoid(), kind, withImage: false })).ok);
    const input = { generationId, roomId, userId, characterId, label: "검증", bonusOnly: false };
    await assert.rejects(reserveChatCharge({ ...input, total: 240 }), /이미 끝났거나/);
    const charge = await reserveChatCharge({ ...input, total: fixed.total });
    assert.equal(charge.chargeId, null);
    await finishGeneration(charge, { status: "done", text: "답변" }, async (tx, prepaid) => {
      const result = await settleReplyCharge(tx, {
        userId, characterId, modelId: "gemini-3-8-flash", fixed, text: "답변", truncated: kind === "regenerate", prepaid, label: "검증",
      });
      assert.equal(result.cost, 0);
      assert.equal(result.paid, 0);
      return result.receipt;
    });
  }
  assert.equal(await getBalance(userId), 1000);
  assert.deepEqual(await db.select().from(pointTransactions).where(eq(pointTransactions.characterId, characterId)), []);
  await settleCreatorEarnings(kstDay());
  assert.deepEqual(await db.select().from(creatorEarnings).where(eq(creatorEarnings.characterId, characterId)), []);
  assert.equal((await creatorStats(creatorId)).paidChats, 0);
  await db.update(user).set({ role: "user" }).where(eq(user.id, userId));
  assert.deepEqual(await visible(), [{ id: normal.id }]);
  assert.deepEqual(await db.select({ id: chatRooms.id }).from(chatRooms)
    .where(and(eq(chatRooms.characterId, characterId), ordinaryRoom)), [{ id: normal.id }]);
});


test("테스트방을 지운 뒤에도 내부 원가는 일반 대화와 구분된다", async () => {
  const { characterId } = await fixture();
  const userId = await newUser({ role: "admin" });
  const [room] = await db.insert(chatRooms).values({ userId, characterId, adminTest: true }).returning();
  const key = process.env.VENICE_API_KEY;
  try {
    // 외부 호출 없이 공급자가 이미 반환한 금액의 기록 경로만 검증한다.
    process.env.VENICE_API_KEY = "local-test";
    await recordUsage({ userId, characterId, roomId: room.id, kind: "chat", modelId: "test", reportedUsd: 0.01 });
  } finally {
    if (key === undefined) delete process.env.VENICE_API_KEY;
    else process.env.VENICE_API_KEY = key;
  }
  await db.delete(chatRooms).where(eq(chatRooms.id, room.id));
  const [cost] = await db.select().from(aiUsage).where(eq(aiUsage.roomId, room.id));
  assert.equal(cost.adminTest, true);
  assert.equal(Number(cost.usdCost), 0.01);
  assert.equal(cost.chargedDrips, 0);
});
