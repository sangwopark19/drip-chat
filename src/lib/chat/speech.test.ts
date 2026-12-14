import assert from "node:assert/strict";
import { after, before, it } from "node:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { eq } from "drizzle-orm";
import { migrate } from "drizzle-orm/pglite/migrator";
import { closeDb, db, getDb } from "@/db";
import { characters, chatRooms, messages, personas, pointTransactions, speechReservations, storageDeletions, user } from "@/db/schema";
import { getBalance, grantPoints, InsufficientPointsError } from "@/lib/points";
import { storage } from "@/lib/storage";
import { purgeStorageDeletions, queueRoomFiles } from "@/lib/storage-cleanup";
import { personaChoice, personaForStart } from "./start-persona";
import { audioAfterEdit, audioFiles, sourceHash, speechInput } from "./audio-files";
import { recoverExpiredSpeech, saveSpeech, SpeechConflict, speechHash, speechQuote } from "./speech";

process.env.PGLITE_DIR = "memory://";
delete process.env.DATABASE_URL;
delete process.env.VENICE_API_KEY;
process.env.STORAGE_DRIVER = "local";
const dir = mkdtempSync(join(tmpdir(), "areun-speech-"));
process.env.STORAGE_LOCAL_DIR = dir;
before(async () => {
  await migrate(getDb() as Parameters<typeof migrate>[0], { migrationsFolder: "./drizzle" });
});
after(async () => {
  await closeDb();
  rmSync(dir, { recursive: true, force: true });
});

const sample = async () => ({ bytes: new Uint8Array([1, 2]), contentType: "audio/mpeg" });
const a = { model: "m", voice: "A", input: "봄".repeat(180) };
const b = { ...a, voice: "B" };

async function fixture(id: string, balance = 100, paid = false) {
  await db.insert(user).values({ id, name: id, email: id + "@example.test" });
  await grantPoints(id, balance, "event", "", { kind: paid ? "paid" : "bonus" });
  const [c] = await db.insert(characters).values({ creatorId: id, name: "서하" }).returning();
  const [r] = await db.insert(chatRooms).values({ characterId: c.id, userId: id }).returning();
  const [msg] = await db.insert(messages).values({ roomId: r.id, id, role: "assistant", content: a.input }).returning();
  return { userId: id, characterId: c.id, name: c.name, bonusOnly: false, msg, speech: a };
}

it("180자 견적과 옛 캐시, 동시 요청·A→B→A, 분기 참조와 마지막 파일 정리", async () => {
  const job = await fixture("ab");
  const old = { hash: speechHash(a), url: "/files/tts/old.mp3" };
  assert.equal(speechQuote(old, a).cost, 0);
  assert.equal(speechQuote(old, b).cost, 20);
  assert.equal(speechQuote(old, { ...a, model: "다름" }).cost, 20);
  assert.equal(speechQuote(old, { ...a, input: "여름" }).cost, 10);
  const first = await saveSpeech(job, async () => {
    await assert.rejects(saveSpeech(job, sample), SpeechConflict);
    return sample();
  });
  const second = await saveSpeech({ ...job, speech: b }, sample);
  const last = await saveSpeech(job, async () => assert.fail("중복 합성"));
  assert.deepEqual([first.cost, second.cost, last.cost], [20, 20, 0]);
  assert.equal(last.url, first.url);
  assert.equal(await getBalance(job.userId), 60);
  const [msg] = await db.select().from(messages).where(eq(messages.id, job.msg.id));
  assert.equal(audioFiles(msg.audio).length, 2);
  const [branch] = await db.insert(chatRooms).values({ characterId: job.characterId, userId: job.userId, branchedFrom: msg.roomId }).returning();
  const [copy] = await db.insert(messages).values({ ...msg, roomId: branch.id, id: "copy" }).returning();
  assert.equal((await saveSpeech({ ...job, msg: copy }, sample)).cost, 0);
  await queueRoomFiles(db, job.userId, [msg.roomId]);
  await db.delete(chatRooms).where(eq(chatRooms.id, msg.roomId));
  const folder = `tts/${msg.roomId}/`;
  await purgeStorageDeletions();
  assert.equal((await storage().list(folder)).length, 2);
  await queueRoomFiles(db, job.userId, [branch.id]);
  await db.delete(chatRooms).where(eq(chatRooms.id, branch.id));
  await purgeStorageDeletions();
  assert.equal((await storage().list(folder)).length, 0);
});

it("합성·저장 실패는 예약한 금액을 한 번만 돌려주고 잠금·파일을 남기지 않는다", async () => {
  const job = await fixture("failed");
  await assert.rejects(saveSpeech(job, async () => { throw Error("모의 합성 실패"); }), /모의 합성 실패/);
  const driver = storage();
  const put = driver.put;
  driver.put = async () => { throw Error("모의 저장 실패"); };
  try { await assert.rejects(saveSpeech(job, sample), /모의 저장 실패/); } finally { driver.put = put; }
  const [msg] = await db.select().from(messages).where(eq(messages.id, job.msg.id));
  assert.equal(msg.ttsJob, null);
  assert.equal(msg.audio, null);
  assert.equal(await getBalance(job.userId), 100);
  const ledger = await db.select().from(pointTransactions).where(eq(pointTransactions.userId, job.userId));
  assert.deepEqual(ledger.map(t => t.amount).sort((a,b) => a-b), [-20, -20, 20, 20, 100]);
  assert.equal(await recoverExpiredSpeech(job.userId), 0);
  assert.equal((await db.select().from(speechReservations)).length, 0);
  await db.update(storageDeletions).set({ createdAt: new Date(0) });
  await purgeStorageDeletions();
  assert.equal((await storage().list(`tts/${msg.roomId}/`)).length, 0);
});

it("합성 전에 잔액을 확보해 다른 메시지가 동시에 쓰지 못하고, 후보를 바꿔도 원래 음성을 받는다", async () => {
  const job = await fixture("one-balance", 20);
  const [other] = await db.insert(messages).values({ roomId: job.msg.roomId, id: "second-message", role: "assistant", content: a.input }).returning();
  let calls = 0;
  const result = await saveSpeech(job, async () => {
    calls++;
    assert.equal(await getBalance(job.userId), 0);
    await assert.rejects(saveSpeech({ ...job, msg: other }, async () => { calls++; return sample(); }), InsufficientPointsError);
    await db.update(messages).set({ content: "새 후보", variants: [a.input, "새 후보"] }).where(eq(messages.id, job.msg.id));
    return sample();
  });
  assert.equal(calls, 1);
  assert.equal(result.cost, 20);
  const [msg] = await db.select().from(messages).where(eq(messages.id, job.msg.id));
  assert.equal(msg.content, "새 후보");
  assert.equal(msg.ttsJob, null);
  assert.equal(speechQuote(msg.audio, a).url, result.url);
  assert.equal(await getBalance(job.userId), 0);
});

it("합성 중 원문을 지워도 합성한 음성을 반환하고 비용은 유지한다", async () => {
  const job = await fixture("removed", 20);
  const result = await saveSpeech(job, async () => {
    await db.delete(messages).where(eq(messages.id, job.msg.id));
    return sample();
  });
  assert.ok(result.url);
  assert.equal(await getBalance(job.userId), 0);
  assert.equal((await db.select().from(speechReservations)).length, 0);
  const folder = `tts/${job.msg.roomId}/`;
  assert.equal((await storage().list(folder)).length, 1);
  await db.update(storageDeletions).set({ createdAt: new Date(0) });
  await purgeStorageDeletions();
  assert.equal((await storage().list(folder)).length, 0);
});

it("중단된 결제는 메시지가 사라져도 환불하고 뒤늦은 합성 실패 때 중복 환불하지 않는다", async () => {
  const job = await fixture("expired", 20, true);
  await assert.rejects(saveSpeech(job, async () => {
    assert.equal(await recoverExpiredSpeech(job.userId), 0);
    await db.delete(messages).where(eq(messages.id, job.msg.id));
    await db.update(speechReservations).set({ expiresAt: new Date(0) }).where(eq(speechReservations.userId, job.userId));
    assert.equal(await recoverExpiredSpeech(), 1);
    assert.equal(await recoverExpiredSpeech(), 0);
    return sample();
  }), SpeechConflict);
  assert.equal(await getBalance(job.userId), 20);
  assert.equal((await db.select().from(pointTransactions).where(eq(pointTransactions.userId, job.userId))).length, 3);
});

it("비상업 보너스 제한과 부족액은 합성 전에 검사한다", async () => {
  for (const job of [await fixture("poor", 19), await fixture("cash", 100, true)]) {
    await assert.rejects(saveSpeech({ ...job, bonusOnly: true }, async () => assert.fail()), InsufficientPointsError);
  }
});

it("추천 저장은 타인 항목과 11번째를 거절하고 기본 설정을 바꾸지 않는다", async () => {
  const { userId } = await fixture("personas");
  const mine = await db.insert(personas).values(Array.from({ length: 9 }, (_, i) => ({ name: "친구" + i, userId, isDefault: i === 0 }))).returning();
  const choice = personaChoice.parse({ name: "사서", description: "옛 친구", isDefault: true });
  const result = await db.transaction(tx => personaForStart(tx, userId, choice));
  assert.ok(result.ok);
  assert.equal((await db.transaction(tx => personaForStart(tx, userId, choice))).ok, false);
  assert.equal((await db.transaction(tx => personaForStart(tx, userId, { id: mine[1].id }))).ok, true);
  assert.equal((await db.transaction(tx => personaForStart(tx, "다른계정", { id: mine[1].id }))).ok, false);
  const rows = await db.select().from(personas).where(eq(personas.userId, userId));
  assert.deepEqual(rows.filter(p => p.isDefault).map(p => p.id), [mine[0].id]);
});

it("지문만 바꾸거나 같은 대사가 다른 후보에 남으면 구형·신형 음성 모두 무료로 다시 듣는다", () => {
  const line = speechInput('*웃으며* @서하@ "안녕!"', [{ name: "서하" }]);
  assert.equal(line, "안녕!");
  const speech = { ...a, input: line };
  const old = { hash: speechHash(speech), url: "old" };
  for (const file of [old, { ...old, source: sourceHash(line) }]) {
    for (const variants of [['*잠시 후* "안녕!"'], ['"또 봐!"', '*돌아보며* "안녕!"']]) {
      const edited = audioAfterEdit(file, variants);
      assert.deepEqual(edited.dropped, []);
      assert.equal(speechQuote(edited.audio, speech).cost, 0);
      assert.equal(speechQuote(edited.audio, { ...speech, input: "다른 말" }).url, undefined);
    }
  }
});

it("후보 하나를 고쳐도 다른 후보의 음성과 두 목소리를 유지하고 바뀐 본문만 정리한다", () => {
  const one = { hash: "a", url: "1a", source: sourceHash("첫째") };
  const two = { hash: "b", url: "1b", source: sourceHash("첫째") };
  const other = { hash: "c", url: "2", source: sourceHash("둘째") };
  const before = { ...other, others: [one, two] };
  assert.deepEqual(audioAfterEdit(before, ["첫째", "수정됨"]), { audio: { ...one, others: [two] }, dropped: ["2"] });
  assert.deepEqual(audioAfterEdit(before, ["수정됨", "둘째"]), { audio: { ...other, others: [] }, dropped: ["1a", "1b"] });
  assert.deepEqual(audioAfterEdit({ hash: "old", url: "old" }, []), { audio: null, dropped: ["old"] });
});
