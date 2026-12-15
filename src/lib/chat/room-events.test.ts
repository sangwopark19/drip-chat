import assert from "node:assert/strict";
import { after, before, describe, test } from "node:test";
import { eq, sql } from "drizzle-orm";
import { migrate } from "drizzle-orm/pglite/migrator";
import { simulateReadableStream } from "ai";
import { MockLanguageModelV4 } from "ai/test";
import { nanoid } from "nanoid";
import { closeDb, db, getDb } from "@/db";
import { characters, chatGenerations, chatRoomEvents, chatRooms, messages, pointLots, user } from "@/db/schema";
import { grantPoints } from "@/lib/points";
import { reserveChatCharge } from "./charge-recovery";
import { claimGeneration } from "./generation";
import type { GenerationInfo } from "./generation-types";
import { DELETE_IDS_MAX, type RoomSync } from "./room-event-types";
import { deletedEvent, emitRoomEvent, pruneRoomEvents, readRoomSync, recordRoomEvent, roomSyncStream } from "./room-events";
import { runGeneration } from "./run-generation";

/*
 * 방 이벤트(다른 탭·기기 화면 동기화) 테스트: 메모리 PGlite에 실제 마이그레이션을 적용한다.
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

async function seedRoom() {
  const userId = `u_${nanoid(10)}`;
  await db.insert(user).values({ id: userId, name: "테스터", email: `${userId}@test.local` });
  const [character] = await db.insert(characters).values({ creatorId: userId, name: "캐릭터" }).returning({ id: characters.id });
  const [room] = await db.insert(chatRooms).values({ userId, characterId: character.id }).returning({ id: chatRooms.id });
  return room.id;
}

async function reserve(roomId: string, generationId: string, total = 0) {
  const [room] = await db.select().from(chatRooms).where(eq(chatRooms.id, roomId));
  if (total) await grantPoints(room.userId, total, "charge");
  return reserveChatCharge({ generationId, roomId, userId: room.userId, characterId: room.characterId, total, label: "테스트", bonusOnly: false });
}

let clock = Date.now();
/** 메시지를 넣는다. 같은 밀리초에 넣어도 넣은 순서가 시간 순서가 되게 시각을 하나씩 늘린다. */
async function addMessage(roomId: string, role: "user" | "assistant", content: string) {
  const id = `m_${nanoid(10)}`;
  await db.insert(messages).values({ id, roomId, role, content, variants: role === "assistant" ? [content] : [], createdAt: new Date(++clock) });
  return id;
}

const newGeneration = (kind: GenerationInfo["kind"] = "submit"): GenerationInfo => ({
  id: `g-${nanoid(12)}`,
  kind,
  messageId: `m_${nanoid(10)}`,
  withImage: false,
});

const roomSeq = async (roomId: string) => (await db.select({ seq: chatRooms.eventSeq }).from(chatRooms).where(eq(chatRooms.id, roomId)))[0]?.seq;

async function sync(roomId: string, afterSeq: number) {
  const result = await readRoomSync(roomId, afterSeq);
  assert.ok(result && result !== "gone", "새 이벤트가 있어야 해요");
  return result;
}

function mockModel(pieces: string[]) {
  return new MockLanguageModelV4({
    doStream: async () => ({
      stream: simulateReadableStream({
        chunkDelayInMs: 5,
        chunks: [
          { type: "stream-start" as const, warnings: [] },
          { type: "text-start" as const, id: "t" },
          ...pieces.map((delta) => ({ type: "text-delta" as const, id: "t", delta })),
          { type: "text-end" as const, id: "t" },
          {
            type: "finish" as const,
            finishReason: { unified: "stop" as const, raw: "stop" },
            usage: {
              inputTokens: { total: 10, noCache: 10, cacheRead: 0, cacheWrite: 0 },
              outputTokens: { total: 10, text: 10, reasoning: 0 },
            },
          },
        ],
      }),
    }),
  });
}

/** SSE 스트림을 읽어 프레임(빈 줄로 나뉜 덩어리)을 차례로 돌려준다. */
function sseReader(stream: ReadableStream<Uint8Array>) {
  const reader = stream.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  return {
    async next(timeoutMs = 3000): Promise<string | null> {
      const until = Date.now() + timeoutMs;
      for (;;) {
        const end = buffer.indexOf("\n\n");
        if (end >= 0) {
          const frame = buffer.slice(0, end);
          buffer = buffer.slice(end + 2);
          return frame;
        }
        const left = until - Date.now();
        if (left <= 0) throw new Error("SSE 프레임이 오지 않았어요");
        const read = await Promise.race([
          reader.read(),
          new Promise<"timeout">((r) => setTimeout(() => r("timeout"), left)),
        ]);
        if (read === "timeout") throw new Error("SSE 프레임이 오지 않았어요");
        if (read.done) return null;
        buffer += decoder.decode(read.value, { stream: true });
      }
    },
    cancel: () => reader.cancel(),
  };
}

/** 데이터 프레임이 나올 때까지 읽는다 (ping 주석은 건너뛴다). */
async function nextSync(reader: ReturnType<typeof sseReader>) {
  for (;;) {
    const frame = await reader.next();
    assert.ok(frame !== null, "스트림이 닫혔어요");
    if (frame.startsWith(":")) continue;
    const lines = Object.fromEntries(frame.split("\n").map((l) => [l.slice(0, l.indexOf(":")), l.slice(l.indexOf(":") + 2)]));
    return { id: lines.id, data: JSON.parse(lines.data) as RoomSync };
  }
}

// ── 쓰기 ────────────────────────────────────────────────────────────────

describe("방 이벤트 쓰기", () => {
  test("방마다 1부터 이어지는 번호로 남고, 동시에 써도 겹치지 않는다", async () => {
    const roomA = await seedRoom();
    const roomB = await seedRoom();
    const seqs = await Promise.all(
      Array.from({ length: 10 }, (_, i) => emitRoomEvent(roomA, { type: "message_edit", messageId: `m_${i}` })),
    );
    assert.deepEqual(
      [...seqs].sort((a, b) => a! - b!),
      Array.from({ length: 10 }, (_, i) => i + 1),
    );
    assert.equal(await roomSeq(roomA), 10);
    assert.equal(await emitRoomEvent(roomB, { type: "messages_reset" }), 1);
  });

  test("변경이 실패해 트랜잭션이 되돌려지면 이벤트와 번호도 남지 않는다", async () => {
    const roomId = await seedRoom();
    await assert.rejects(
      db.transaction(async (tx) => {
        await recordRoomEvent(tx, roomId, { type: "message_edit", messageId: "m_x" });
        throw new Error("변경 실패");
      }),
    );
    assert.equal(await roomSeq(roomId), 0);
    assert.equal(await readRoomSync(roomId, 0), null);
  });

  test("없는 방에는 남기지 않는다", async () => {
    assert.equal(await emitRoomEvent("00000000-0000-4000-8000-000000000000", { type: "messages_reset" }), null);
  });

  test("많이 지우면 ID를 나열하지 않고 목록을 다시 받게 한다", () => {
    assert.deepEqual(deletedEvent(["a", "b"]), { type: "message_delete", messageIds: ["a", "b"] });
    assert.deepEqual(deletedEvent(Array.from({ length: DELETE_IDS_MAX + 1 }, (_, i) => `m_${i}`)), { type: "messages_reset" });
  });
});

// ── 읽기 ────────────────────────────────────────────────────────────────

describe("방 이벤트 읽기", () => {
  test("새 이벤트가 없으면 null, 있으면 이벤트와 가리키는 메시지의 지금 상태를 함께 준다", async () => {
    const roomId = await seedRoom();
    assert.equal(await readRoomSync(roomId, 0), null);
    const userId = await addMessage(roomId, "user", "안녕");
    const generation = newGeneration();
    await emitRoomEvent(roomId, { type: "generation_start", generation, userMessageId: userId });
    const replyId = await addMessage(roomId, "assistant", "첫 답변");
    await emitRoomEvent(roomId, { type: "generation_end", generationId: generation.id, messageId: replyId, status: "done" });
    // 이벤트를 남긴 뒤에 바뀐 내용도 지금 상태로 받는다.
    await db.update(messages).set({ content: "고친 답변" }).where(eq(messages.id, replyId));

    const first = await sync(roomId, 0);
    assert.equal(first.seq, 2);
    assert.deepEqual(
      first.events.map((e) => e.type),
      ["generation_start", "generation_end"],
    );
    assert.deepEqual(first.events[0], { seq: 1, type: "generation_start", generation, userMessageId: userId });
    assert.equal(first.messages[userId]?.content, "안녕");
    assert.equal(first.messages[userId]?.role, "user");
    assert.equal(first.messages[replyId]?.content, "고친 답변");
    assert.equal(first.snapshot, undefined);
    assert.equal(await readRoomSync(roomId, 2), null);

    // 그사이 지워진 메시지는 null로 알린다.
    await db.delete(messages).where(eq(messages.id, replyId));
    await emitRoomEvent(roomId, { type: "message_image", messageId: replyId });
    const second = await sync(roomId, 2);
    assert.deepEqual(second.events, [{ seq: 3, type: "message_image", messageId: replyId }]);
    assert.equal(second.messages[replyId], null);
  });

  test("다른 방의 메시지는 가리켜도 보내지 않는다", async () => {
    const roomA = await seedRoom();
    const roomB = await seedRoom();
    const other = await addMessage(roomB, "assistant", "남의 방");
    await emitRoomEvent(roomA, { type: "message_edit", messageId: other });
    const result = await sync(roomA, 0);
    assert.equal(result.messages[other], null);
  });

  test("번호가 이어지지 않으면(지난 이벤트 정리·모르는 번호) 최근 메시지 전체와 생성 중인 답변을 보낸다", async () => {
    const roomId = await seedRoom();
    const a = await addMessage(roomId, "user", "하나");
    const b = await addMessage(roomId, "assistant", "둘");
    for (let i = 0; i < 3; i++) await emitRoomEvent(roomId, { type: "message_edit", messageId: b });
    const generation = newGeneration();
    assert.deepEqual(await claimGeneration({ ...generation, roomId }), { ok: true });

    // 하루 지난 이벤트는 cron이 지운다.
    await db
      .update(chatRoomEvents)
      .set({ createdAt: sql`now() - interval '2 days'` })
      .where(sql`${chatRoomEvents.roomId} = ${roomId} and ${chatRoomEvents.seq} <= 2`);
    await pruneRoomEvents();

    const gap = await sync(roomId, 0);
    assert.equal(gap.seq, 3);
    assert.deepEqual(
      gap.snapshot?.messages.map((m) => [m.id, m.content]),
      [
        [a, "하나"],
        [b, "둘"],
      ],
    );
    assert.deepEqual(gap.snapshot?.generation, generation);
    // 이어지는 번호면 snapshot 없이 이벤트만 준다.
    assert.equal((await readRoomSync(roomId, 2)) === null, false);
    assert.equal((await sync(roomId, 2)).snapshot, undefined);

    // 화면이 서버보다 큰 번호를 알면(개발 DB 초기화 등) 서버 번호로 다시 맞춘다.
    const ahead = await sync(roomId, 99);
    assert.equal(ahead.seq, 3);
    assert.deepEqual(ahead.events, []);
    assert.equal(ahead.snapshot?.messages.length, 2);
  });

  test("채팅 초기화는 목록을 통째로 다시 받게 한다", async () => {
    const roomId = await seedRoom();
    await addMessage(roomId, "user", "지울 메시지");
    await db.transaction(async (tx) => {
      await tx.delete(messages).where(eq(messages.roomId, roomId));
      await recordRoomEvent(tx, roomId, { type: "messages_reset" });
    });
    const result = await sync(roomId, 0);
    assert.deepEqual(result.snapshot, { messages: [], generation: null });
  });

  test("방 행을 읽은 뒤에 생긴 번호는 이번 묶음에 넣지 않는다 (함께 보내는 메시지 수와 어긋나지 않게)", async () => {
    const roomId = await seedRoom();
    await emitRoomEvent(roomId, { type: "messages_reset" });
    // 방 번호를 아직 올리지 않은 이벤트 (방 행을 읽은 직후 커밋된 이벤트와 같은 상황)
    await db.insert(chatRoomEvents).values({ roomId, seq: 2, type: "message_delete", data: { messageIds: ["m_x"] } });
    const result = await sync(roomId, 0);
    assert.deepEqual(
      result.events.map((e) => e.seq),
      [1],
    );
    assert.equal(result.seq, 1);
  });

  test("방이 지워졌으면 gone", async () => {
    const roomId = await seedRoom();
    await db.delete(chatRooms).where(eq(chatRooms.id, roomId));
    assert.equal(await readRoomSync(roomId, 0), "gone");
  });
});

// ── 답변 생성과 함께 ─────────────────────────────────────────────────────

describe("답변 생성 이벤트", () => {
  test("생성 끝(generation_end)은 답변 저장과 같은 트랜잭션에 남아, 받은 화면은 저장된 답변을 바로 본다", async () => {
    const roomId = await seedRoom();
    const generation = newGeneration();
    assert.deepEqual(await claimGeneration({ ...generation, roomId }), { ok: true });
    const run = runGeneration({
      generation,
      call: { model: mockModel(["안녕", "하세요"]), instructions: "테스트", messages: [{ role: "user", content: "안녕" }] },
      save: async (tx, text) => {
        await tx.insert(messages).values({ id: generation.messageId, roomId, role: "assistant", content: text, variants: [text] });
      },
      charge: await reserve(roomId, generation.id),
      flushMs: 20,
    });
    await run.stream.pipeTo(new WritableStream());
    assert.equal((await run.done).status, "done");

    const result = await sync(roomId, 0);
    assert.deepEqual(result.events, [
      { seq: 1, type: "generation_end", generationId: generation.id, messageId: generation.messageId, status: "done" },
    ]);
    assert.equal(result.messages[generation.messageId]?.content, "안녕하세요");
  });

  test("끝 이벤트에 함께 저장한 사용자 메시지를 실어, 시작 이벤트를 놓친 화면도 질문을 받는다", async () => {
    const roomId = await seedRoom();
    const userMessageId = await addMessage(roomId, "user", "안녕");
    const generation = newGeneration();
    assert.deepEqual(await claimGeneration({ ...generation, roomId }), { ok: true });
    const run = runGeneration({
      generation,
      userMessageId,
      call: { model: mockModel(["반가워"]), instructions: "테스트", messages: [{ role: "user", content: "안녕" }] },
      save: async (tx, text) => {
        await tx.insert(messages).values({ id: generation.messageId, roomId, role: "assistant", content: text, variants: [text] });
      },
      charge: await reserve(roomId, generation.id),
      flushMs: 20,
    });
    await run.stream.pipeTo(new WritableStream());

    const result = await sync(roomId, 0);
    assert.deepEqual(result.events, [
      { seq: 1, type: "generation_end", generationId: generation.id, messageId: generation.messageId, status: "done", userMessageId },
    ]);
    assert.equal(result.messages[userMessageId]?.content, "안녕");
    assert.equal(result.messages[generation.messageId]?.content, "반가워");
  });

  test("저장이 실패하고 환불도 실패하면 생성 기록에 환불했다고 남기지 않는다", async () => {
    const roomId = await seedRoom();
    const generation = newGeneration();
    assert.deepEqual(await claimGeneration({ ...generation, roomId }), { ok: true });
    const charge = await reserve(roomId, generation.id, 60);
    // 원래 묶음을 찾지 못하면 환불을 완료 처리하지 않고 재시도할 수 있게 예약이 남는다.
    await db.delete(pointLots).where(eq(pointLots.userId, charge.userId));
    const run = runGeneration({
      generation,
      call: { model: mockModel(["안녕"]), instructions: "테스트", messages: [{ role: "user", content: "안녕" }] },
      save: async () => {
        throw new Error("저장 실패");
      },
      charge,
      flushMs: 20,
    });
    await run.stream.pipeTo(new WritableStream());
    const outcome = await run.done;
    assert.equal(outcome.status, "failed");
    assert.equal(outcome.refunded, false);
    const [row] = await db.select({ status: chatGenerations.status, refunded: chatGenerations.refunded }).from(chatGenerations).where(eq(chatGenerations.id, generation.id));
    assert.deepEqual(row, { status: "streaming", refunded: false });
  });

  test("답변 저장이 실패하면 저장 이벤트는 되돌리고 실패로 한 번만 남긴다", async () => {
    const roomId = await seedRoom();
    const generation = newGeneration();
    assert.deepEqual(await claimGeneration({ ...generation, roomId }), { ok: true });
    const run = runGeneration({
      generation,
      call: { model: mockModel(["안녕"]), instructions: "테스트", messages: [{ role: "user", content: "안녕" }] },
      save: async () => {
        throw new Error("저장 실패");
      },
      charge: await reserve(roomId, generation.id),
      flushMs: 20,
    });
    await run.stream.pipeTo(new WritableStream());
    assert.equal((await run.done).status, "failed");

    const result = await sync(roomId, 0);
    assert.deepEqual(
      result.events.map((e) => (e.type === "generation_end" ? e.status : e.type)),
      ["failed"],
    );
    assert.equal(result.messages[generation.messageId], null);
  });
});

// ── SSE ─────────────────────────────────────────────────────────────────

describe("방 이벤트 SSE", () => {
  test("밀린 이벤트를 바로 보내고, 그 뒤 생긴 이벤트는 다음 확인 때 보낸다", async () => {
    const roomId = await seedRoom();
    const id = await addMessage(roomId, "assistant", "답변");
    await emitRoomEvent(roomId, { type: "message_edit", messageId: id });

    const reader = sseReader(roomSyncStream(roomId, 0, { durationMs: 5000, pollMs: 20 }));
    assert.equal(await reader.next(), "retry: 1500");
    const first = await nextSync(reader);
    assert.equal(first.id, "1");
    assert.equal(first.data.messages[id]?.content, "답변");

    await db.transaction(async (tx) => {
      await tx.update(messages).set({ content: "다음 후보" }).where(eq(messages.id, id));
      await recordRoomEvent(tx, roomId, { type: "variant_switch", messageId: id });
    });
    const second = await nextSync(reader);
    assert.equal(second.id, "2");
    assert.deepEqual(second.data.events, [{ seq: 2, type: "variant_switch", messageId: id }]);
    assert.equal(second.data.messages[id]?.content, "다음 후보");
    await reader.cancel();
  });

  test("보낼 것이 없으면 연결 유지 주석을 보내고, 시간이 지나면 닫는다", async () => {
    const roomId = await seedRoom();
    const reader = sseReader(roomSyncStream(roomId, 0, { durationMs: 200, pollMs: 20, pingMs: 50 }));
    assert.equal(await reader.next(), "retry: 1500");
    assert.equal(await reader.next(), ": ping");
    for (;;) {
      const frame = await reader.next();
      if (frame === null) break;
      assert.equal(frame, ": ping");
    }
  });

  test("방이 지워지면 gone을 보내고 닫는다", async () => {
    const roomId = await seedRoom();
    const reader = sseReader(roomSyncStream(roomId, 0, { durationMs: 5000, pollMs: 20 }));
    assert.equal(await reader.next(), "retry: 1500");
    await db.delete(chatRooms).where(eq(chatRooms.id, roomId));
    assert.equal(await reader.next(), "event: gone\ndata: {}");
    assert.equal(await reader.next(), null);
  });
});
