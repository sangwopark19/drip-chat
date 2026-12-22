import assert from "node:assert/strict";
import { after, before, describe, test } from "node:test";
import { and, eq, sql } from "drizzle-orm";
import { migrate } from "drizzle-orm/pglite/migrator";
import { simulateReadableStream } from "ai";
import { MockLanguageModelV4 } from "ai/test";
import { nanoid } from "nanoid";
import { closeDb, db, getDb } from "@/db";
import { characters, chatGenerations, chatRooms, messages, pointTransactions, user } from "@/db/schema";
import { commandLayout } from "@/lib/reply-layout";
import { getBalance, grantPoints, type Executor } from "@/lib/points";
import {
  claimGeneration,
  claimReplyImage,
  getGeneration,
  replayGeneration,
  requestStop,
  waitForGeneration,
  type ChatStreamChunk,
} from "./generation";
import type { GenerationInfo, ReplyReceipt } from "./generation-types";
import { reserveChatCharge } from "./charge-recovery";
import { runGeneration, type SaveEnd } from "./run-generation";

/*
 * 답변 생성 작업 테스트: 메모리 PGlite에 실제 마이그레이션을 적용하고 AI SDK 모의 모델로 스트리밍한다.
 * 실행: pnpm test
 */

process.env.PGLITE_DIR = "memory://";
delete process.env.DATABASE_URL;
delete process.env.VENICE_API_KEY;

before(async () => {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  await migrate(getDb() as any, { migrationsFolder: "./drizzle" });
});
after(() => closeDb());

// ── 도우미 ──────────────────────────────────────────────────────────────

const usage = {
  inputTokens: { total: 10, noCache: 10, cacheRead: 0, cacheWrite: 0 },
  outputTokens: { total: 10, text: 10, reasoning: 0 },
};

/** 조각을 차례로 흘리는 모의 모델. error면 본문 중간에 오류를 낸다. finishReason length는 출력 상한에 걸려 끝난 답변이다. */
function mockModel(
  pieces: string[],
  opts: { chunkDelayMs?: number; initialDelayMs?: number; error?: boolean; finishReason?: "stop" | "length"; usage?: typeof usage } = {},
) {
  const finishReason = opts.finishReason ?? "stop";
  return new MockLanguageModelV4({
    doStream: async () => ({
      stream: simulateReadableStream({
        initialDelayInMs: opts.initialDelayMs ?? 0,
        chunkDelayInMs: opts.chunkDelayMs ?? 5,
        chunks: [
          { type: "stream-start" as const, warnings: [] },
          { type: "text-start" as const, id: "t" },
          ...pieces.map((delta) => ({ type: "text-delta" as const, id: "t", delta })),
          ...(opts.error ? [{ type: "error" as const, error: new Error("boom") }] : []),
          { type: "text-end" as const, id: "t" },
          { type: "finish" as const, finishReason: { unified: finishReason, raw: finishReason }, usage: opts.usage ?? usage },
        ],
      }),
    }),
  });
}

const pieces = (n: number) => Array.from({ length: n }, (_, i) => `조각${i} `);
const joined = (n: number) => pieces(n).join("").trim();

async function seedRoom() {
  const userId = `u_${nanoid(10)}`;
  await db.insert(user).values({ id: userId, name: "테스터", email: `${userId}@test.local` });
  const [character] = await db.insert(characters).values({ creatorId: userId, name: "캐릭터" }).returning({ id: characters.id });
  const [room] = await db.insert(chatRooms).values({ userId, characterId: character.id }).returning({ id: chatRooms.id });
  return { userId, roomId: room.id };
}

function newGeneration(kind: GenerationInfo["kind"] = "submit"): GenerationInfo {
  return { id: `g-${nanoid(12)}`, kind, messageId: `m_${nanoid(10)}`, withImage: false };
}

/** 생성을 맡고 실행한다. 저장은 실제처럼 트랜잭션 안에서 답변 메시지를 넣는다. 저장이 받은 끝 정보(잘림 여부)도 남긴다. */
async function start(
  roomId: string,
  model: MockLanguageModelV4,
  opts: {
    layout?: GenerationInfo["layout"];
    save?: (tx: Executor, text: string, end: SaveEnd) => Promise<ReplyReceipt | void>;
    timeoutMs?: number;
  } = {},
) {
  const generation = newGeneration();
  if (opts.layout) generation.layout = opts.layout;
  assert.deepEqual(await claimGeneration({ ...generation, roomId }), { ok: true });
  const [room] = await db.select().from(chatRooms).where(eq(chatRooms.id, roomId));
  await grantPoints(room.userId, 100, "admin", "테스트 지급");
  const charge = await reserveChatCharge({
    generationId: generation.id, roomId, characterId: room.characterId, userId: room.userId,
    total: 30, label: "테스트 대화", bonusOnly: false,
  });
  const calls = { saved: [] as string[], ends: [] as SaveEnd[] };
  const refunds = async () => (await db.select().from(pointTransactions).where(and(
    eq(pointTransactions.chatChargeId, charge.chargeId!), eq(pointTransactions.type, "refund"),
  ))).length;
  const run = runGeneration({
    generation,
    call: { model, instructions: "테스트", messages: [{ role: "user", content: "안녕" }] },
    save: async (tx, text, end) => {
      calls.ends.push(end);
      if (opts.save) return opts.save(tx, text, end);
      calls.saved.push(text);
      await tx.insert(messages).values({ id: generation.messageId, roomId, role: "assistant", content: text });
    },
    charge,
    flushMs: 20,
    timeoutMs: opts.timeoutMs,
  });
  return { generation, calls, refunds, ...run };
}

async function readAll(stream: ReadableStream<ChatStreamChunk>) {
  const reader = stream.getReader();
  const chunks: ChatStreamChunk[] = [];
  for (;;) {
    const { done, value } = await reader.read();
    if (done) return chunks;
    chunks.push(value);
  }
}

const textOf = (chunks: ChatStreamChunk[]) =>
  chunks
    .map((c) => (c.type === "text-delta" ? c.delta : ""))
    .join("")
    .trim();

async function waitFor(check: () => Promise<boolean>, timeoutMs = 3000) {
  const until = Date.now() + timeoutMs;
  while (!(await check())) {
    if (Date.now() > until) throw new Error("기다리던 상태가 되지 않았어요");
    await new Promise((r) => setTimeout(r, 10));
  }
}

const savedMessage = async (id: string) => (await db.select().from(messages).where(eq(messages.id, id)))[0];

// ── 생성·저장 ─────────────────────────────────────────────────────────

describe("답변 생성", () => {
  test("양식은 첫 조각보다 먼저 전송하고 다시 연결해도 유지한다", async () => {
    const { roomId } = await seedRoom();
    const run = await start(roomId, mockModel(pieces(3)), { layout: { format: "board" } });
    const chunks = await readAll(run.stream);
    const row = await getGeneration(roomId, run.generation.id);
    assert.deepEqual(row?.layout, { format: "board" });
    const replay = await readAll(replayGeneration(row!));
    assert.deepEqual(chunks[0], { type: "data-generation", data: run.generation, transient: true });
    assert.deepEqual(replay[0], chunks[0]);
    assert.equal(textOf(replay), joined(3));
  });

  test("맞춤 양식은 스트림과 재접속에 같은 허용 트리를 보내며 잘리면 미완료로 남긴다", async () => {
    const { roomId } = await seedRoom();
    const layout = commandLayout({ format: "custom", template: "<div>{{본문}}</div><script>제거</script>" });
    const run = await start(roomId, mockModel(pieces(5), { finishReason: "length" }), { layout });
    const stream = await readAll(run.stream);
    const row = await getGeneration(roomId, run.generation.id);
    assert.deepEqual(row?.layout, { ...layout, incomplete: true });
    const replay = await readAll(replayGeneration(row!));
    assert.doesNotMatch(JSON.stringify(replay), /제거|script/);
    assert.deepEqual(stream[0], { type: "data-generation", data: run.generation, transient: true });
    assert.equal(textOf(replay), joined(5));
  });

  test("끝까지 만들면 답변을 저장하고 결과(data-end)와 finish를 보낸다", async () => {
    const { roomId } = await seedRoom();
    const run = await start(roomId, mockModel(pieces(5)));
    const chunks = await readAll(run.stream);
    const outcome = await run.done;

    assert.equal(outcome.status, "done");
    assert.equal(textOf(chunks), joined(5));
    assert.deepEqual(
      chunks.slice(0, 2).map((c) => c.type),
      ["data-generation", "start"],
    );
    assert.deepEqual(
      chunks.slice(-2).map((c) => c.type),
      ["data-end", "finish"],
    );
    assert.deepEqual(chunks.at(-2), { type: "data-end", data: { status: "done", refunded: false }, transient: true });
    assert.deepEqual(run.calls.saved, [joined(5)]);
    // 정상 종료는 모델 출력 사용량을 정산에 넘긴다 (본문 + 추론).
    assert.deepEqual(run.calls.ends, [{ status: "done", truncated: false, usage: { outputTokens: 10, reasoningTokens: 0 } }]);
    assert.equal(await run.refunds(), 0);
    const row = await getGeneration(roomId, run.generation.id);
    assert.equal(row?.status, "done");
    assert.equal(row?.text, joined(5));
    assert.equal((await savedMessage(run.generation.messageId))?.content, joined(5));
  });

  test("출력 상한에 걸려 끝나면 잘린 답변으로 저장하고, 저장이 정산한 차감 내역을 data-end에 싣는다", async () => {
    const { roomId } = await seedRoom();
    const receipt: ReplyReceipt = {
      chars: 700,
      outputTokens: 10,
      baseTokens: 1300,
      reasoningTokens: 0,
      estimated: false,
      base: 60,
      output: 0,
      thinking: 0,
      truncated: true,
      refunded: 60,
      returned: 60,
      balance: 940,
    };
    const run = await start(roomId, mockModel(pieces(5), { finishReason: "length" }), {
      save: async (tx, text) => {
        await tx.insert(messages).values({ id: `m_${nanoid(10)}`, roomId, role: "assistant", content: text });
        return receipt;
      },
    });
    const chunks = await readAll(run.stream);
    const outcome = await run.done;
    assert.deepEqual(run.calls.ends, [{ status: "done", truncated: true, usage: { outputTokens: 10, reasoningTokens: 0 } }]);
    assert.deepEqual(outcome.receipt, receipt);
    assert.deepEqual(chunks.at(-2), { type: "data-end", data: { status: "done", refunded: true, receipt }, transient: true });
  });

  test("추론 토큰이 있으면 전체 출력과 그중 추론을 함께 넘긴다", async () => {
    const { roomId } = await seedRoom();
    const thinking = { ...usage, outputTokens: { total: 40, text: 10, reasoning: 30 } };
    const run = await start(roomId, mockModel(pieces(3), { usage: thinking }));
    await readAll(run.stream);
    await run.done;
    assert.deepEqual(run.calls.ends, [{ status: "done", truncated: false, usage: { outputTokens: 40, reasoningTokens: 30 } }]);
  });

  test("빈 답변은 저장하지 않고 돌려준다", async () => {
    const { roomId } = await seedRoom();
    const run = await start(roomId, mockModel(["  "]));
    const chunks = await readAll(run.stream);
    const outcome = await run.done;
    assert.equal(outcome.status, "failed");
    assert.equal(outcome.note, "empty");
    assert.equal(await run.refunds(), 1);
    assert.deepEqual(run.calls.saved, []);
    assert.deepEqual(chunks.at(-3), { type: "data-balance", data: 100, transient: true });
    assert.deepEqual(chunks.at(-2), { type: "data-end", data: { status: "failed", refunded: true }, transient: true });
  });

  test("모델 오류는 한 번만 돌려주고 저장하지 않으며 error를 보낸다", async () => {
    const { roomId } = await seedRoom();
    const run = await start(roomId, mockModel(pieces(3), { error: true }));
    const chunks = await readAll(run.stream);
    const outcome = await run.done;
    // SDK가 onError 뒤 onEnd를 다시 불러도 정리는 한 번이다.
    await new Promise((r) => setTimeout(r, 50));
    assert.equal(outcome.status, "failed");
    assert.equal(await run.refunds(), 1);
    assert.deepEqual(run.calls.saved, []);
    assert.deepEqual(chunks.at(-2), { type: "data-balance", data: 100, transient: true });
    assert.equal(chunks.at(-1)?.type, "error");
    assert.ok(!chunks.some((c) => c.type === "finish"));
    assert.equal((await getGeneration(roomId, run.generation.id))?.status, "failed");
    assert.equal(await savedMessage(run.generation.messageId), undefined);
  });

  test("답변 저장이 실패하면 생성 기록도 되돌리고(트랜잭션) 돌려준다", async () => {
    const { roomId } = await seedRoom();
    const run = await start(roomId, mockModel(pieces(3)), {
      save: async () => {
        throw new Error("저장 실패");
      },
    });
    const chunks = await readAll(run.stream);
    const outcome = await run.done;
    assert.equal(outcome.status, "failed");
    assert.equal(outcome.note, "save_failed");
    assert.equal(await run.refunds(), 1);
    assert.ok(chunks.some((c) => c.type === "error"));
    const row = await getGeneration(roomId, run.generation.id);
    assert.equal(row?.status, "failed");
    assert.equal(row?.refunded, true);
  });
});

// ── 이어보기 ──────────────────────────────────────────────────────────

describe("이어보기", () => {
  test("연결이 끊겨도 서버는 끝까지 만들어 저장하고, 이어보기는 처음부터 끝까지 다시 보낸다", async () => {
    const { roomId } = await seedRoom();
    const run = await start(roomId, mockModel(pieces(30), { chunkDelayMs: 10 }));

    // 몇 조각 받다가 끊는다 (새로고침).
    const reader = run.stream.getReader();
    for (let i = 0; i < 6; i++) await reader.read();
    await reader.cancel();

    // 저장된 본문이 생기면 다른 화면이 들어와 이어 본다.
    await waitFor(async () => Boolean((await getGeneration(roomId, run.generation.id))?.text));
    const row = await getGeneration(roomId, run.generation.id);
    assert.equal(row?.status, "streaming");
    const replay = await readAll(replayGeneration(row!, { pollMs: 15 }));
    const outcome = await run.done;

    assert.equal(outcome.status, "done");
    assert.deepEqual(run.calls.saved, [joined(30)]);
    assert.equal(await run.refunds(), 0);
    // 재생은 생성 정보 → start(같은 답변 ID) → 본문 → 결과 → finish 순서다.
    assert.deepEqual(replay[0], { type: "data-generation", data: run.generation, transient: true });
    assert.deepEqual(replay[1], { type: "start", messageId: run.generation.messageId });
    assert.equal(textOf(replay), joined(30));
    assert.ok(replay.filter((c) => c.type === "text-delta").length > 1, "끝나기 전에 붙어서 여러 번 나눠 받는다");
    assert.deepEqual(
      replay.slice(-3).map((c) => c.type),
      ["text-end", "data-end", "finish"],
    );
    // 이어보기가 끝을 봤을 때는 답변이 이미 저장돼 있다.
    assert.equal((await savedMessage(run.generation.messageId))?.content, joined(30));
  });

  test("이미 끝난 생성도 화면이 물으면 최종본을 보낸다 (새로고침 사이에 끝난 경우)", async () => {
    const { roomId } = await seedRoom();
    const run = await start(roomId, mockModel(pieces(4)));
    await readAll(run.stream);
    await run.done;
    const replay = await readAll(replayGeneration((await getGeneration(roomId, run.generation.id))!, { pollMs: 15 }));
    assert.equal(textOf(replay), joined(4));
    assert.deepEqual(replay.at(-2), { type: "data-end", data: { status: "done", refunded: false }, transient: true });
  });

  test("실패한 생성을 이어 보면 error로 끝난다", async () => {
    const { roomId } = await seedRoom();
    const run = await start(roomId, mockModel(pieces(3), { error: true }));
    await readAll(run.stream);
    await run.done;
    const replay = await readAll(replayGeneration((await getGeneration(roomId, run.generation.id))!, { pollMs: 15 }));
    assert.equal(replay.at(-1)?.type, "error");
  });
});

// ── 중복 방지 ─────────────────────────────────────────────────────────

describe("중복 방지", () => {
  test("같은 방에 생성 중인 답변이 있으면 두 번째 요청을 차감 전에 거절한다", async () => {
    const { roomId } = await seedRoom();
    const first = newGeneration();
    assert.deepEqual(await claimGeneration({ ...first, roomId }), { ok: true });
    assert.deepEqual(await claimGeneration({ ...newGeneration(), roomId }), { ok: false, reason: "busy" });
    // 같은 요청을 다시 보내도(재시도) 새로 시작하지 않는다.
    assert.deepEqual(await claimGeneration({ ...first, roomId }), { ok: false, reason: "duplicate" });
    // 다른 방은 영향이 없다.
    const other = await seedRoom();
    assert.deepEqual(await claimGeneration({ ...newGeneration(), roomId: other.roomId }), { ok: true });
  });

  test("끝난 뒤에는 다시 보낼 수 있다", async () => {
    const { roomId } = await seedRoom();
    const run = await start(roomId, mockModel(pieces(2)));
    await readAll(run.stream);
    await run.done;
    assert.deepEqual(await claimGeneration({ ...newGeneration(), roomId }), { ok: true });
  });

  test("서버가 죽어 오래 남은 생성은 정리하고 새 요청을 받는다", async () => {
    const { roomId } = await seedRoom();
    const dead = newGeneration();
    await claimGeneration({ ...dead, roomId });
    await db
      .update(chatGenerations)
      .set({ createdAt: sql`now() - interval '10 minutes'` })
      .where(eq(chatGenerations.id, dead.id));
    assert.deepEqual(await claimGeneration({ ...newGeneration(), roomId }), { ok: true });
    assert.equal((await getGeneration(roomId, dead.id))?.status, "failed");
  });

  test("답변 뒤 장면 이미지는 여러 화면 중 한 곳만 맡는다", async () => {
    const { roomId } = await seedRoom();
    const run = await start(roomId, mockModel(pieces(2)));
    await readAll(run.stream);
    await run.done;
    const { id, messageId } = run.generation;
    assert.equal(await claimReplyImage(roomId, id, messageId), true);
    assert.equal(await claimReplyImage(roomId, id, messageId), false);
    assert.equal(await claimReplyImage(roomId, id, "m_other"), false);
  });

  test("전송 중 연결이 끊겨도 차감은 한 번이다 (이어보기는 차감하지 않는다)", async () => {
    const { roomId, userId } = await seedRoom();
    const run = await start(roomId, mockModel(pieces(10), { chunkDelayMs: 5 }));

    const reader = run.stream.getReader();
    await reader.read();
    await reader.cancel();
    const row = await getGeneration(roomId, run.generation.id);
    await readAll(replayGeneration(row!, { pollMs: 10 }));
    await readAll(replayGeneration((await getGeneration(roomId, run.generation.id))!, { pollMs: 10 }));
    await run.done;
    assert.equal(await getBalance(userId), 70);
    const txs = await db.select().from(pointTransactions).where(eq(pointTransactions.userId, userId));
    assert.deepEqual(txs.map((t) => t.type).sort(), ["admin", "chat"]);
  });
});

// ── 중단·환불 ─────────────────────────────────────────────────────────

describe("중단", () => {
  test("본문이 나온 뒤 멈추면 받은 부분까지 저장하고 돌려주지 않는다", async () => {
    const { roomId } = await seedRoom();
    const layout = commandLayout({ format: "custom", template: "<b>{{본문}}</b>" });
    const run = await start(roomId, mockModel(pieces(200), { chunkDelayMs: 10 }), { layout });
    void readAll(run.stream);
    await waitFor(async () => ((await getGeneration(roomId, run.generation.id))?.text.length ?? 0) > 10);

    await requestStop(roomId, run.generation.id);
    const row = await waitForGeneration(roomId, run.generation.id, 3000, 10);
    const outcome = await run.done;

    assert.equal(outcome.status, "stopped");
    assert.equal(row?.status, "stopped");
    assert.deepEqual(row?.layout, { ...layout, incomplete: true });
    assert.equal(row?.refunded, false);
    assert.equal(await run.refunds(), 0);
    assert.equal(run.calls.saved.length, 1);
    const partial = run.calls.saved[0];
    assert.ok(partial.length > 0 && partial.length < joined(200).length, "모델 호출을 중간에 멈췄다");
    assert.ok(joined(200).startsWith(partial));
    // 사용자가 멈춘 것은 잘림이 아니다 (받은 글자까지 센다).
    assert.deepEqual(run.calls.ends, [{ status: "stopped", truncated: false }]);
    assert.equal(row?.text, partial);
    assert.equal((await savedMessage(run.generation.messageId))?.content, partial);
  });

  test("본문이 나오기 전에 멈추면 저장하지 않고 차감한 드립을 돌려준다", async () => {
    const { roomId, userId } = await seedRoom();
    const run = await start(roomId, mockModel(pieces(5), { initialDelayMs: 5000 }));

    const chunks = readAll(run.stream);
    await requestStop(roomId, run.generation.id);
    const outcome = await run.done;

    assert.equal(outcome.status, "stopped");
    assert.equal(outcome.refunded, true);
    assert.equal(await run.refunds(), 1);
    assert.deepEqual(run.calls.saved, []);
    assert.equal(await getBalance(userId), 100);
    assert.deepEqual((await chunks).at(-2), { type: "data-end", data: { status: "stopped", refunded: true }, transient: true });
    const row = await getGeneration(roomId, run.generation.id);
    assert.equal(row?.status, "stopped");
    assert.equal(row?.refunded, true);
  });

  test("요청이 서버에 닿기 전에 멈추면 그 요청은 시작하지 않는다 (차감 없음)", async () => {
    const { roomId } = await seedRoom();
    const generation = newGeneration();
    await requestStop(roomId, generation.id);
    assert.deepEqual(await claimGeneration({ ...generation, roomId }), { ok: false, reason: "cancelled" });
    // 같은 방의 다음 요청은 막지 않는다.
    assert.deepEqual(await claimGeneration({ ...newGeneration(), roomId }), { ok: true });
  });

  test("다른 사람 방의 생성은 멈출 수 없다", async () => {
    const mine = await seedRoom();
    const other = await seedRoom();
    const run = await start(other.roomId, mockModel(pieces(20), { chunkDelayMs: 10 }));
    await requestStop(mine.roomId, run.generation.id);
    const chunks = await readAll(run.stream);
    assert.equal((await run.done).status, "done");
    assert.equal(textOf(chunks), joined(20));
  });

  test("제한 시간이 지나면 스스로 멈추고 받은 부분까지 저장한다", async () => {
    const { roomId } = await seedRoom();
    const run = await start(roomId, mockModel(pieces(200), { chunkDelayMs: 10 }), { timeoutMs: 300 });
    await readAll(run.stream);
    const outcome = await run.done;
    assert.equal(outcome.status, "stopped");
    assert.equal(outcome.note, "timeout");
    assert.equal(outcome.saved, true);
    assert.deepEqual(run.calls.ends, [{ status: "stopped", truncated: true }]);
    assert.equal(await run.refunds(), 0);
  });
});
