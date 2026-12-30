import { currentRoomMode } from "@/lib/chat/room-mode";
import "server-only";
import { and, asc, desc, eq, gt, inArray, lt, lte, sql } from "drizzle-orm";
import { db } from "@/db";
import { notBlockedRoom } from "@/lib/access/blocks";
import { chatGenerations, chatRoomEvents, chatRooms, messages, type MessageMeta } from "@/db/schema";
import { ROOM_MESSAGES_LIMIT } from "@/lib/config";
import type { Executor } from "@/lib/points";
import type { GenerationInfo, GenerationKind } from "./generation-types";
import { DELETE_IDS_MAX, type RoomEvent, type RoomEventInput, type RoomSync, type SyncMessage } from "./room-event-types";

/*
 * 방 이벤트 (chat_room_events): 이미 열려 있는 다른 탭·기기 화면을 새로고침 없이 맞춘다.
 * - 쓰기: 변경과 같은 트랜잭션에서 방 행의 event_seq를 올리고 그 번호로 이벤트를 남긴다(recordRoomEvent).
 *   방 행 잠금 때문에 같은 방의 이벤트는 번호 순서대로 커밋되어, 받는 쪽이 앞 번호를 건너뛰고 뒤 번호를 먼저 보는 일이 없다.
 * - 읽기: 화면이 보일 때만 SSE(roomSyncStream)를 열고, 서버는 1초마다 방의 event_seq만 읽다가 늘면 새 이벤트와
 *   가리키는 메시지의 지금 상태를 보낸다. Redis·Realtime 없이 Postgres만 쓴다(PGlite·Supabase 같은 코드).
 * - 번호가 이어지지 않으면(하루 지난 이벤트는 cron이 지운다) 최근 메시지 전체를 보내 다시 맞춘다.
 */

/** SSE가 방의 새 이벤트를 확인하는 주기 */
export const SYNC_POLL_MS = 1000;
/** 보낼 것이 없을 때 연결 유지용 주석을 보내는 주기 (프록시가 쉬는 연결을 끊지 않게) */
export const SYNC_PING_MS = 20_000;
/** 연결이 끊기면 브라우저(EventSource)가 다시 붙기까지 기다리는 시간 */
export const SYNC_RETRY_MS = 1500;
/** 한 번에 보내는 이벤트 수 (넘으면 다음 확인에서 이어 보낸다) */
const SYNC_BATCH_MAX = 100;

/**
 * 방 이벤트를 남긴다. 반드시 그 변경과 같은 트랜잭션 안에서 부른다(방 행을 잠가 번호를 올린다).
 * 남긴 번호를 돌려준다 (방이 없으면 null).
 */
export async function recordRoomEvent(tx: Executor, roomId: string, event: RoomEventInput) {
  const [room] = await tx
    .update(chatRooms)
    .set({ eventSeq: sql`${chatRooms.eventSeq} + 1` })
    .where(eq(chatRooms.id, roomId))
    .returning({ seq: chatRooms.eventSeq });
  if (!room) return null;
  const { type, ...data } = event;
  await tx.insert(chatRoomEvents).values({ roomId, seq: room.seq, type, data });
  return room.seq;
}

/** 다른 변경 없이 이벤트만 남긴다 (자체 트랜잭션). */
export function emitRoomEvent(roomId: string, event: RoomEventInput) {
  return db.transaction((tx) => recordRoomEvent(tx, roomId, event));
}

/** 지운 메시지 이벤트. 너무 많이 지웠으면 ID를 나열하지 않고 목록을 통째로 다시 받게 한다. */
export function deletedEvent(ids: string[]): RoomEventInput {
  return ids.length > DELETE_IDS_MAX ? { type: "messages_reset" } : { type: "message_delete", messageIds: ids };
}

const syncColumns = {
  id: messages.id,
  role: messages.role,
  content: messages.content,
  variants: messages.variants,
  attachments: messages.attachments,
  meta: messages.meta,
};

/** meta는 단축어 기록과 후보별 출력 양식만 골라 보낸다 (나머지는 화면에 맞출 필요가 없다) */
const toSyncMessage = ({
  meta,
  ...m
}: {
  id: string;
  role: string;
  content: string;
  variants: string[];
  attachments: SyncMessage["attachments"];
  meta: MessageMeta;
}): SyncMessage =>
  m.role === "user"
    ? { ...m, role: "user", command: meta.command ? { id: meta.command.id, name: meta.command.name } : null }
    : { ...m, role: "assistant", ...(meta.layouts && { layouts: meta.layouts }) };

/** 이벤트가 가리키는 메시지 (지금 상태를 함께 보낸다) */
function touchedMessageIds(event: RoomEvent): string[] {
  switch (event.type) {
    case "generation_start":
      return event.userMessageId ? [event.userMessageId] : [];
    case "generation_end":
      // 시작 이벤트를 남기지 못했어도 사용자 메시지를 함께 맞춘다 (사용자 메시지 → 답변 순서).
      return event.userMessageId ? [event.userMessageId, event.messageId] : [event.messageId];
    case "message_edit":
    case "variant_switch":
    case "message_image":
      return [event.messageId];
    default:
      return [];
  }
}

/** 화면 첫 그림과 같은 범위(최근 ROOM_MESSAGES_LIMIT개)의 메시지와 생성 중인 답변 */
async function roomSnapshot(roomId: string): Promise<NonNullable<RoomSync["snapshot"]>> {
  const [rows, [active]] = await Promise.all([
    db
      .select(syncColumns)
      .from(messages)
      .where(eq(messages.roomId, roomId))
      .orderBy(desc(messages.createdAt), desc(messages.id))
      .limit(ROOM_MESSAGES_LIMIT),
    db
      .select({ id: chatGenerations.id, kind: chatGenerations.kind, messageId: chatGenerations.messageId, withImage: chatGenerations.withImage })
      .from(chatGenerations)
      .where(and(eq(chatGenerations.roomId, roomId), eq(chatGenerations.status, "streaming"))),
  ]);
  const generation: GenerationInfo | null = active ? { ...active, kind: active.kind as GenerationKind } : null;
  return { messages: rows.reverse().map(toSyncMessage), generation };
}

/**
 * after 번호 뒤에 생긴 이벤트 묶음. 새 이벤트가 없으면 null, 방이 지워졌으면 "gone".
 * 평소에는 방 행 하나만 읽는다 (SSE가 1초마다 부른다).
 */
export async function readRoomSync(roomId: string, after: number, userId?: string): Promise<RoomSync | "gone" | null> {
  const [room] = await db
    .select({ seq: chatRooms.eventSeq, messageCount: chatRooms.messageCount })
    .from(chatRooms)
    .where(and(eq(chatRooms.id, roomId), userId ? and(eq(chatRooms.userId, userId), currentRoomMode(userId), notBlockedRoom(userId)) : undefined));
  if (!room) return "gone";
  if (room.seq === after) return null;

  const rows =
    room.seq > after
      ? await db
          .select({ seq: chatRoomEvents.seq, type: chatRoomEvents.type, data: chatRoomEvents.data })
          .from(chatRoomEvents)
          // 방 행을 읽은 뒤 커밋된 이벤트는 다음 확인 때 보낸다 (함께 보내는 messageCount가 이 번호 기준이라).
          .where(and(eq(chatRoomEvents.roomId, roomId), gt(chatRoomEvents.seq, after), lte(chatRoomEvents.seq, room.seq)))
          .orderBy(asc(chatRoomEvents.seq))
          .limit(SYNC_BATCH_MAX)
      : [];
  const events = rows.map((r) => ({ ...r.data, seq: r.seq, type: r.type }) as RoomEvent);
  // 번호가 이어지지 않으면(지난 이벤트가 정리됐거나 화면이 모르는 번호) 이벤트만으로는 맞출 수 없다.
  const resync = events[0]?.seq !== after + 1 || events.some((e) => e.type === "messages_reset");

  const ids = [...new Set(events.flatMap(touchedMessageIds))];
  const found = ids.length
    ? await db
        .select(syncColumns)
        .from(messages)
        .where(and(eq(messages.roomId, roomId), inArray(messages.id, ids)))
    : [];
  const current = new Map(found.map((m) => [m.id, toSyncMessage(m)]));

  return {
    seq: events.at(-1)?.seq ?? room.seq,
    events,
    messages: Object.fromEntries(ids.map((id) => [id, current.get(id) ?? null])),
    messageCount: room.messageCount,
    ...(resync ? { snapshot: await roomSnapshot(roomId) } : {}),
  };
}

/**
 * 방 이벤트 SSE 스트림. 처음에 after 뒤의 이벤트를 바로 보내고, 그다음은 pollMs마다 확인해 생기면 보낸다.
 * durationMs가 지나면 닫는다 (서버리스 실행 시간 제한 안에서). 브라우저는 마지막 id(Last-Event-ID)로 다시 붙는다.
 * 받는 쪽이 끊으면 더 읽지 않는다 (pull 방식).
 */
export function roomSyncStream(
  roomId: string,
  after: number,
  opts: { durationMs: number; userId?: string; pollMs?: number; pingMs?: number },
): ReadableStream<Uint8Array> {
  const encoder = new TextEncoder();
  const pollMs = opts.pollMs ?? SYNC_POLL_MS;
  const pingMs = opts.pingMs ?? SYNC_PING_MS;
  const deadline = Date.now() + opts.durationMs;
  let seq = after;
  let first = true;
  let lastWrite = Date.now();
  let cancelled = false;

  const send = (controller: ReadableStreamDefaultController<Uint8Array>, text: string) => {
    controller.enqueue(encoder.encode(text));
    lastWrite = Date.now();
  };

  return new ReadableStream<Uint8Array>({
    start(controller) {
      send(controller, `retry: ${SYNC_RETRY_MS}\n\n`);
    },
    async pull(controller) {
      for (;;) {
        if (!first) await sleep(pollMs);
        first = false;
        if (cancelled) return;
        if (Date.now() > deadline) return controller.close();
        let sync: Awaited<ReturnType<typeof readRoomSync>>;
        try {
          sync = await readRoomSync(roomId, seq, opts.userId);
        } catch (err) {
          // 닫으면 브라우저가 잠시 뒤 마지막 번호로 다시 붙는다.
          console.error("[chat] 방 이벤트를 읽지 못했어요", err);
          return controller.close();
        }
        if (cancelled) return;
        if (sync === "gone") {
          send(controller, "event: gone\ndata: {}\n\n");
          return controller.close();
        }
        if (sync) {
          seq = sync.seq;
          return send(controller, `id: ${sync.seq}\ndata: ${JSON.stringify(sync)}\n\n`);
        }
        if (Date.now() - lastWrite >= pingMs) return send(controller, ": ping\n\n");
      }
    },
    cancel() {
      cancelled = true;
    },
  });
}

/** 하루 지난 방 이벤트를 지운다 (cron). 그보다 오래 떨어져 있던 화면은 메시지 목록을 통째로 다시 받는다. */
export async function pruneRoomEvents() {
  await db.delete(chatRoomEvents).where(lt(chatRoomEvents.createdAt, sql`now() - interval '1 day'`));
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
