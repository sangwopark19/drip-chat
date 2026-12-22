import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, test } from "node:test";
import { eq, sql } from "drizzle-orm";
import { migrate } from "drizzle-orm/pglite/migrator";
import { closeDb, db, getDb } from "@/db";
import { aiModels, characters, chatGenerations, chatRooms, freeReplyUses, messages, pointTransactions, user } from "@/db/schema";
import { finishGeneration, reserveChatCharge } from "@/lib/chat/charge-recovery";
import { claimGeneration, expireStaleGenerations, getGeneration, pruneGenerations } from "@/lib/chat/generation";
import { messageCost } from "@/lib/chat/pricing";
import { settleReplyCharge } from "@/lib/chat/reply-charge";
import { settleCreatorEarnings } from "@/lib/creator";
import type { OutputMultiplier } from "@/lib/config";
import { FreeReplyGoneError, freeReplies, freeRepliesUsed } from "@/lib/free-replies";
import { getBalance, grantPoints, kstDay, shiftDay } from "@/lib/points";

/*
 * 출석한 날의 무료 답변 횟수: 동시에 보내도 넘지 않고, 받지 못한 답변은 돌려주고, 지갑·제작자 정산과 섞이지 않는다.
 */
delete process.env.DATABASE_URL;
process.env.PGLITE_DIR = "memory://";
const MODEL = { id: "light", cost: 10, supportsReasoning: false };
const today = kstDay();

before(async () => {
  await migrate(getDb() as Parameters<typeof migrate>[0], { migrationsFolder: "./drizzle" });
  await db.insert(aiModels).values({ id: MODEL.id, name: "가벼운 모델", cost: MODEL.cost });
});
after(closeDb);

async function fixture(paid = 0) {
  const userId = randomUUID();
  const maker = randomUUID();
  await db.insert(user).values([userId, maker].map((id) => ({ id, name: "회원", email: id + "@example.invalid" })));
  await db.update(user).set({ creatorGrade: "sprout" }).where(eq(user.id, maker));
  const [work] = await db.insert(characters).values({
    creatorId: maker, name: "작품", status: "published", visibility: "public", publishedAt: new Date(),
  }).returning();
  if (paid) await grantPoints(userId, paid, "charge");
  const room = async () => (await db.insert(chatRooms).values({ userId, characterId: work.id }).returning())[0].id;
  return { userId, maker, characterId: work.id, room };
}
type Fixture = Awaited<ReturnType<typeof fixture>>;

async function start(f: Fixture, opts: { limit?: number; day?: string; id?: string; total?: number; roomId?: string } = {}) {
  const generationId = opts.id ?? randomUUID();
  const messageId = randomUUID();
  const roomId = opts.roomId ?? await f.room();
  assert.ok((await claimGeneration({ id: generationId, roomId, messageId, kind: "submit", withImage: false })).ok);
  const base = { generationId, roomId, userId: f.userId, characterId: f.characterId };
  const charge = await reserveChatCharge({
    ...base, total: opts.total ?? 0, label: "대화", bonusOnly: false,
    freeReply: { day: opts.day ?? today, limit: opts.limit ?? 6, modelId: MODEL.id },
  });
  return { ...base, messageId, ...charge };
}
type Started = Awaited<ReturnType<typeof start>>;

/** 무료 답변으로 보낼 때 받는 값 (길이 고정가만 남는다) */
const freePrice = (multiplier: OutputMultiplier) =>
  messageCost({ model: { ...MODEL, tier: "standard" }, multiplier, thinking: "low", unlimitedPass: false, freeReply: true, noteExtended: false, memoryChunks: 0 });

function answer(charge: Started, chars: number, { truncated = false, multiplier = 1 as OutputMultiplier } = {}) {
  const text = "가".repeat(chars);
  return finishGeneration(charge, { status: "done", text }, async (tx, prepaid) => {
    const reply = await settleReplyCharge(tx, {
      userId: charge.userId, characterId: charge.characterId, modelId: MODEL.id, fixed: freePrice(multiplier), prepaid, text,
      truncated, label: "대화",
    });
    await tx.insert(messages).values({ id: charge.messageId, roomId: charge.roomId, role: "assistant", content: text, cost: reply.cost, paidCost: reply.paid });
    return reply.receipt;
  });
}
const uses = (userId: string) => db.select().from(freeReplyUses).where(eq(freeReplyUses.userId, userId));
const fail = (charge: Started) => finishGeneration(charge, { status: "failed", text: "" });

test("모델 값만 없앤다. 무제한 이용권이 있으면 횟수를 쓰지 않고, 길이와 노트 값은 그대로 받는다", () => {
  const model = { ...MODEL, tier: "standard" as const };
  const input = { model, multiplier: 1 as const, thinking: "low" as const, freeReply: true };
  const plain = messageCost({ ...input, unlimitedPass: false, noteExtended: false, memoryChunks: 0 });
  assert.deepEqual([plain.total, plain.base, plain.freeReply], [0, 0, true]);
  const extras = messageCost({ ...input, unlimitedPass: false, noteExtended: true, memoryChunks: 0 });
  assert.ok(extras.total > 0 && extras.base === 0 && extras.freeReply);
  const long = freePrice(2);
  assert.ok(long.length > 0 && long.total === long.length && long.freeReply);
  const pass = messageCost({ ...input, unlimitedPass: true, noteExtended: false, memoryChunks: 0 });
  assert.deepEqual([pass.total, pass.freeReply, pass.coveredByPass], [0, false, true]);
});

test("여러 방에서 한꺼번에 보내도 하루 횟수를 넘지 않고, 거절된 요청은 아무것도 차감하지 않는다", async () => {
  const f = await fixture(100);
  const results = await Promise.allSettled(Array.from({ length: 6 }, () => start(f, { limit: 3, total: 5 })));
  const refused = results.flatMap((r) => (r.status === "rejected" ? [r.reason] : []));
  assert.equal(refused.length, 3);
  assert.ok(refused.every((e) => e instanceof FreeReplyGoneError));
  assert.equal((await uses(f.userId)).length, 3);
  assert.equal(await getBalance(f.userId), 85);
  for (const r of results) if (r.status === "fulfilled") await answer(r.value, 1500);
  assert.equal(await freeRepliesUsed(f.userId, today), 3);
});

test("기본 설정의 답변은 0크라운이고 횟수를 쓴다. 무료 몫은 거래 내역과 제작자 정산에 남지 않는다", async () => {
  const f = await fixture();
  await grantPoints(f.userId, 100, "event");
  const charge = await start(f);
  assert.equal(charge.chargeId, null);
  const end = await answer(charge, 1500);
  assert.deepEqual([end?.receipt?.freeReply, end?.receipt?.base, end?.receipt?.balance], ["used", 0, 100]);
  assert.equal(await freeRepliesUsed(f.userId, today), 1);
  assert.equal((await db.select().from(pointTransactions).where(eq(pointTransactions.userId, f.userId))).length, 1);
  // 길이를 2배로 켜 둔 답변은 길이 고정가만 받는다.
  const { length } = freePrice(2);
  const long = await answer(await start(f, { total: length }), 1500, { multiplier: 2 });
  assert.deepEqual([long?.receipt?.freeReply, long?.receipt?.base, long?.receipt?.output, long?.receipt?.balance], ["used", 0, length, 100 - length]);
  await settleCreatorEarnings(today);
  const [maker] = await db.select().from(user).where(eq(user.id, f.maker));
  assert.equal(maker.stars, 0);
});

test("실패·본문 전 중단·짧게 끊긴 답변은 횟수를 돌려주고, 길게 끊긴 답변은 쓴 것으로 남긴다", async () => {
  const f = await fixture(100);
  await fail(await start(f));
  await finishGeneration(await start(f), { status: "stopped", text: "" });
  const short = await answer(await start(f, { total: 10 }), 300, { truncated: true });
  assert.deepEqual([short?.receipt?.freeReply, short?.receipt?.refunded], ["returned", 10]);
  assert.equal(await freeRepliesUsed(f.userId, today), 0);
  assert.equal(await getBalance(f.userId), 100);
  const long = await answer(await start(f), 1200, { truncated: true });
  assert.equal(long?.receipt?.freeReply, "used");
  assert.equal(await freeRepliesUsed(f.userId, today), 1);
  // 길게 끊긴 긴 답변은 길이 값만 돌려주고 무료 횟수는 쓴 것으로 남긴다.
  const { length } = freePrice(2);
  const cut = await answer(await start(f, { total: length }), 1200, { truncated: true, multiplier: 2 });
  assert.deepEqual([cut?.receipt?.freeReply, cut?.receipt?.returned, cut?.receipt?.balance], ["used", length, 100]);
  assert.equal(await freeRepliesUsed(f.userId, today), 2);
});

test("서버가 멈춰 끝나지 못한 답변은 정리 전에도 세지 않고, 정리하면 기록까지 지운다", async () => {
  const f = await fixture(100);
  const free = await start(f, { limit: 2 });
  const withExtra = await start(f, { limit: 2, total: 5 });
  assert.equal(await freeRepliesUsed(f.userId, today), 2);
  await db.update(chatGenerations).set({ createdAt: sql`now() - interval '1 hour'` }).where(eq(chatGenerations.roomId, free.roomId));
  await db.update(chatGenerations).set({ createdAt: sql`now() - interval '1 hour'` }).where(eq(chatGenerations.roomId, withExtra.roomId));
  assert.equal(await freeRepliesUsed(f.userId, today), 0);
  const [a, b] = [await start(f, { limit: 2 }), await start(f, { limit: 2 })];
  await Promise.all([expireStaleGenerations(), fail(free)]);
  assert.equal((await getGeneration(free.roomId, free.generationId))?.status, "failed");
  assert.deepEqual((await uses(f.userId)).map((u) => u.generationId).sort(), [a.generationId, b.generationId].sort());
  assert.equal(await getBalance(f.userId), 100);
  // 늦게 도착한 완료는 저장하지 않는다.
  assert.equal(await answer(free, 1500), null);
});

test("KST 자정에 횟수가 새로 시작하고, 어제 시작한 답변이 끝나도 오늘 횟수를 건드리지 않는다", async () => {
  const f = await fixture();
  const yesterday = shiftDay(today, -1);
  const late = await start(f, { day: yesterday, limit: 1 });
  await assert.rejects(start(f, { day: yesterday, limit: 1 }), FreeReplyGoneError);
  const now = await start(f, { limit: 1 });
  await answer(late, 1500);
  await answer(now, 1500);
  assert.deepEqual([await freeRepliesUsed(f.userId, yesterday), await freeRepliesUsed(f.userId, today)], [1, 1]);
});

test("방을 지웠다가 같은 생성 ID를 다시 써도 횟수를 늘릴 수 없다", async () => {
  const f = await fixture();
  const first = await start(f, { limit: 2 });
  await db.delete(chatRooms).where(eq(chatRooms.id, first.roomId));
  assert.equal(await fail(first), null);
  assert.equal(await freeRepliesUsed(f.userId, today), 1);
  await assert.rejects(start(f, { limit: 2, id: first.generationId }), FreeReplyGoneError);
  assert.equal((await uses(f.userId)).length, 1);
});

test("화면 안내: 숨긴 모델·선공개 모델·0크라운 모델은 무료 답변으로 알리지 않고, 지난 기록은 한 달 뒤 지운다", async () => {
  const f = await fixture();
  const rules = { modelId: MODEL.id, limit: 6 };
  await answer(await start(f), 1500);
  await db.insert(freeReplyUses).values({ userId: f.userId, generationId: randomUUID(), day: shiftDay(today, -31), modelId: MODEL.id });
  assert.deepEqual(await freeReplies(f.userId, today, rules, true), { ...rules, name: "가벼운 모델", left: 5, ready: true });
  assert.equal(await freeReplies(f.userId, today, null, true), null);
  for (const patch of [{ enabled: false }, { cost: 0 }, { earlyTier: "count", earlyUntil: new Date(Date.now() + 60_000) }]) {
    await db.update(aiModels).set(patch).where(eq(aiModels.id, MODEL.id));
    assert.equal(await freeReplies(f.userId, today, rules, true), null, JSON.stringify(patch));
    await db.update(aiModels).set({ enabled: true, cost: MODEL.cost, earlyTier: "", earlyUntil: null }).where(eq(aiModels.id, MODEL.id));
  }
  await pruneGenerations();
  assert.deepEqual((await uses(f.userId)).map((u) => u.day), [today]);
});
