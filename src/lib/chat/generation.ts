import "server-only";
import { and, eq, lt, ne, sql } from "drizzle-orm";
import type { UIMessage, UIMessageChunk } from "ai";
import { db } from "@/db";
import { chatGenerations } from "@/db/schema";
import type { Executor } from "@/lib/points";
import type { ChatStreamData, GenerationEnd, GenerationInfo, GenerationKind } from "./generation-types";
import { recordRoomEvent } from "./room-events";

/*
 * 답변 생성 작업 (chat_generations).
 * - 생성 중인 본문을 짧은 주기로 DB에 저장해, 새로고침·탭 이동·다른 기기에서 다시 들어와도 이어 본다(replayGeneration).
 *   Redis 같은 별도 저장소 없이 Postgres만으로 동작한다. 이어 보는 화면은 저장 주기만큼(1초 미만) 끊겨 보인다.
 * - 방마다 생성 중인 작업은 하나다(부분 유니크 인덱스). 같은 방에 동시에 보낸 두 번째 요청은 차감 전에 거절된다.
 * - 사용자가 누른 중단은 stop_requested로 남기고, 생성 중인 서버가 본문을 저장할 때 확인해 멈춘다.
 * - 끝내기(finishGeneration)는 '생성 중' 상태에서만 한 번 성공하므로 같은 생성을 두 번 저장·환불하지 않는다.
 */

export type GenerationRow = typeof chatGenerations.$inferSelect;
export type ChatStreamMessage = UIMessage<never, ChatStreamData>;
export type ChatStreamChunk = UIMessageChunk<never, ChatStreamData>;

/** 생성 하나에 허용하는 시간. 채팅 라우트 maxDuration(300초)보다 먼저 스스로 멈춰 받은 부분을 정리한다. */
export const GENERATION_TIMEOUT_MS = 280_000;
/** 시작한 지 이만큼 지나도 생성 중이면 서버가 중간에 죽은 것으로 본다 (maxDuration + 여유) */
export const STALE_AFTER_MS = 330_000;
/** 생성 중 본문 저장·중단 확인 주기 */
export const FLUSH_INTERVAL_MS = 700;
/** 이어보기가 저장된 본문을 다시 읽는 주기 */
export const REPLAY_POLL_MS = 500;

export const FAILED_MESSAGE = "응답을 만들지 못했어요. 차감한 크라운은 돌려드렸어요. 잠시 후 다시 시도해 주세요.";

const isStreaming = eq(chatGenerations.status, "streaming");
const staleSql = sql`${chatGenerations.createdAt} < now() - (${STALE_AFTER_MS}::int * interval '1 millisecond')`;

export function generationInfo(row: GenerationRow): GenerationInfo {
  return { id: row.id, kind: row.kind as GenerationKind, messageId: row.messageId, withImage: row.withImage, ...(row.layout && { layout: row.layout }) };
}

/** 앱 서버 시계로 본 대략적인 판단 (정리는 DB 시계로 한다) */
function looksStale(row: GenerationRow) {
  return row.status === "streaming" && Date.now() - row.createdAt.getTime() > STALE_AFTER_MS;
}

export type ClaimResult = { ok: true } | { ok: false; reason: "busy" | "duplicate" | "cancelled" };

/**
 * 생성 작업을 맡는다 (차감 전에 부른다). 같은 방에 생성 중인 작업이 있으면 거절한다.
 * 서버가 죽어 끝나지 못한 오래된 작업은 정리하고 한 번 더 시도한다.
 * cancelled: 요청이 서버에 닿기 전에 사용자가 이미 중단을 눌렀다.
 */
export async function claimGeneration(input: {
  id: string;
  roomId: string;
  messageId: string;
  kind: GenerationKind;
  layout?: GenerationInfo["layout"];
  withImage: boolean;
}): Promise<ClaimResult> {
  for (let attempt = 0; attempt < 2; attempt++) {
    const inserted = await db
      .insert(chatGenerations)
      .values({ ...input, status: "streaming" })
      .onConflictDoNothing()
      .returning({ id: chatGenerations.id });
    if (inserted.length) return { ok: true };
    const [same] = await db
      .select({ roomId: chatGenerations.roomId, status: chatGenerations.status })
      .from(chatGenerations)
      .where(eq(chatGenerations.id, input.id));
    if (same) return { ok: false, reason: same.roomId === input.roomId && same.status === "cancelled" ? "cancelled" : "duplicate" };
    if (attempt === 0 && (await expireStaleGenerations(input.roomId)) > 0) continue;
    return { ok: false, reason: "busy" };
  }
  return { ok: false, reason: "busy" };
}

/** 차감 전에 실패한 요청의 생성 기록을 지워 다음 요청을 막지 않게 한다. */
export async function releaseGeneration(id: string) {
  await db.delete(chatGenerations).where(and(eq(chatGenerations.id, id), isStreaming));
}

/**
 * 서버가 중간에 죽어(시간 초과·배포 등) 끝나지 못한 생성을 실패로 정리한다. 정리한 개수를 돌려준다.
 * 차감은 생성하던 서버만 알고 있어 여기서는 돌려주지 않는다 (정상 경로는 280초 제한에서 스스로 정리한다).
 */
export async function expireStaleGenerations(roomId?: string) {
  const rows = await db
    .update(chatGenerations)
    .set({ status: "failed", finishedAt: new Date() })
    .where(and(isStreaming, roomId ? eq(chatGenerations.roomId, roomId) : undefined, staleSql))
    .returning({ id: chatGenerations.id });
  if (rows.length) console.error("[chat] 끝나지 못한 생성을 정리했어요", rows.map((r) => r.id).join(","));
  return rows.length;
}

/** 이 방에서 생성 중인 작업 */
export async function activeGeneration(roomId: string): Promise<GenerationRow | null> {
  const [row] = await db.select().from(chatGenerations).where(and(eq(chatGenerations.roomId, roomId), isStreaming));
  if (!row) return null;
  if (looksStale(row) && (await expireStaleGenerations(roomId)) > 0) return null;
  return row;
}

export async function getGeneration(roomId: string, id: string): Promise<GenerationRow | null> {
  const [row] = await db
    .select()
    .from(chatGenerations)
    .where(and(eq(chatGenerations.id, id), eq(chatGenerations.roomId, roomId)));
  return row ?? null;
}

/**
 * 생성 중인 본문을 모아 주기적으로 저장하고, 그때마다 사용자가 중단을 눌렀는지 확인한다.
 * 저장은 모델 스트림을 늦추지 않도록 따로 돈다 (한 번에 하나씩).
 */
export function trackGeneration(id: string, opts: { onStopRequested: () => void; intervalMs?: number }) {
  let text = "";
  let saved = "";
  let stopSeen = false;
  let running: Promise<void> | null = null;

  const tick = async () => {
    try {
      const next = text;
      const where = and(eq(chatGenerations.id, id), isStreaming);
      const [row] =
        next !== saved
          ? await db.update(chatGenerations).set({ text: next }).where(where).returning({ stop: chatGenerations.stopRequested })
          : await db.select({ stop: chatGenerations.stopRequested }).from(chatGenerations).where(where);
      if (row) saved = next;
      if (row?.stop && !stopSeen) {
        stopSeen = true;
        opts.onStopRequested();
      }
    } catch (err) {
      console.error("[chat] 생성 중 본문을 저장하지 못했어요", err);
    }
  };
  const timer = setInterval(() => {
    running ??= tick().finally(() => {
      running = null;
    });
  }, opts.intervalMs ?? FLUSH_INTERVAL_MS);

  return {
    append(delta: string) {
      text += delta;
    },
    get text() {
      return text;
    },
    /** 주기 저장을 멈추고 진행 중인 저장이 끝나길 기다린다. */
    async close() {
      clearInterval(timer);
      await running;
    },
  };
}

/**
 * 생성을 끝낸다. '생성 중 → 끝 상태' 변경과 답변 저장(save), 방 이벤트(generation_end)를 한 트랜잭션으로 묶어
 * 이어보기·다른 화면이 끝남을 보면 답변도 이미 저장돼 있게 하고, 이미 끝난 생성(다른 곳에서 정리됨)은 건드리지 않는다.
 * 이 호출이 끝냈으면 true.
 */
export async function finishGeneration(
  id: string,
  end: { layout?: GenerationInfo["layout"]; status: "done" | "stopped" | "failed"; text: string; refunded: boolean },
  save?: (tx: Executor) => Promise<void>,
  /** 끝 이벤트에 함께 실을 사용자 메시지 (시작 이벤트를 남기지 못했어도 다른 화면이 질문을 받는다) */
  event?: { userMessageId?: string },
) {
  return db.transaction(async (tx) => {
    const [row] = await tx
      .update(chatGenerations)
      .set({ layout: end.layout, status: end.status, text: end.text, refunded: end.refunded, finishedAt: new Date() })
      .where(and(eq(chatGenerations.id, id), isStreaming))
      .returning({ roomId: chatGenerations.roomId, messageId: chatGenerations.messageId });
    if (!row) return false;
    if (save) await save(tx);
    await recordRoomEvent(tx, row.roomId, {
      type: "generation_end",
      generationId: id,
      messageId: row.messageId,
      status: end.status,
      ...(event?.userMessageId ? { userMessageId: event.userMessageId } : {}),
    });
    return true;
  });
}

/**
 * 사용자가 누른 중단을 남긴다. 아직 생성 기록이 없으면(요청이 서버에 닿기 전) 시작 전 취소로 남겨
 * 뒤늦게 도착한 그 요청이 차감·생성하지 않게 한다.
 */
export async function requestStop(roomId: string, id: string) {
  for (let attempt = 0; attempt < 2; attempt++) {
    const [marked] = await db
      .update(chatGenerations)
      .set({ stopRequested: true })
      .where(and(eq(chatGenerations.id, id), eq(chatGenerations.roomId, roomId), isStreaming))
      .returning({ id: chatGenerations.id });
    if (marked) return;
    const inserted = await db
      .insert(chatGenerations)
      .values({ id, roomId, messageId: "", kind: "submit", status: "cancelled", stopRequested: true, finishedAt: new Date() })
      .onConflictDoNothing()
      .returning({ id: chatGenerations.id });
    if (inserted.length) return;
    // 그사이 요청이 생성을 시작했으면 다시 표시한다. 이미 끝났거나 다른 방의 ID면 그대로 둔다.
    const row = await getGeneration(roomId, id);
    if (row?.status !== "streaming") return;
  }
}

/** 생성이 끝날 때까지(최대 timeoutMs) 기다린 뒤의 기록 */
export async function waitForGeneration(roomId: string, id: string, timeoutMs = 8000, pollMs = 250) {
  const until = Date.now() + timeoutMs;
  for (;;) {
    const row = await getGeneration(roomId, id);
    if (!row || row.status !== "streaming" || Date.now() > until) return row;
    if (looksStale(row)) await expireStaleGenerations(roomId);
    else await sleep(pollMs);
  }
}

/** 답변 뒤 장면 이미지를 이 화면이 맡는다. 다른 화면이 이미 맡았으면 false (같은 답변에 두 번 차감하지 않게). */
export async function claimReplyImage(roomId: string, id: string, messageId: string) {
  const rows = await db
    .update(chatGenerations)
    .set({ imageClaimed: true })
    .where(
      and(
        eq(chatGenerations.id, id),
        eq(chatGenerations.roomId, roomId),
        eq(chatGenerations.messageId, messageId),
        eq(chatGenerations.imageClaimed, false),
      ),
    )
    .returning({ id: chatGenerations.id });
  return rows.length > 0;
}

/** 끝난 지 오래된 생성 기록을 지운다 (cron). */
export async function pruneGenerations() {
  await expireStaleGenerations();
  await db
    .delete(chatGenerations)
    .where(and(ne(chatGenerations.status, "streaming"), lt(chatGenerations.createdAt, sql`now() - interval '1 day'`)));
}

/**
 * 생성 기록을 UI 메시지 스트림으로 다시 보낸다 (이어보기).
 * 지금까지 저장된 본문을 한 번에 보내고, 끝날 때까지 다시 읽어 늘어난 만큼 이어 보낸다.
 * 화면(useChat resumeStream)은 첫 start에서 그 답변을 비우고 이 재생으로 다시 채운다 (DefaultChatTransport의 resumeStreamIsReplay).
 * 받는 쪽이 끊으면 더 읽지 않는다 (pull 방식).
 */
export function replayGeneration(
  row: GenerationRow,
  opts: { pollMs?: number; deadlineMs?: number } = {},
): ReadableStream<ChatStreamChunk> {
  const pollMs = opts.pollMs ?? REPLAY_POLL_MS;
  const deadline = Date.now() + (opts.deadlineMs ?? STALE_AFTER_MS);
  const textId = "replay";
  let current = row;
  let sent = 0;
  let textStarted = false;
  let cancelled = false;

  const textChunks = (text: string): ChatStreamChunk[] => {
    if (text.length <= sent) return [];
    const chunks: ChatStreamChunk[] = textStarted ? [] : [{ type: "text-start", id: textId }];
    textStarted = true;
    chunks.push({ type: "text-delta", id: textId, delta: text.slice(sent) });
    sent = text.length;
    return chunks;
  };

  const endChunks = (): ChatStreamChunk[] => {
    const chunks: ChatStreamChunk[] = textStarted ? [{ type: "text-end", id: textId }] : [];
    // 실패는 화면에서 오류로 처리한다 (차감은 생성하던 서버가 이미 돌려줬다).
    if (current.status === "failed") return [...chunks, { type: "error", errorText: FAILED_MESSAGE }];
    const end: GenerationEnd = { status: current.status as GenerationEnd["status"], refunded: current.refunded, ...(current.layout && { layout: current.layout }) };
    return [...chunks, { type: "data-end", data: end, transient: true }, { type: "finish" }];
  };

  return new ReadableStream<ChatStreamChunk>({
    start(controller) {
      controller.enqueue({ type: "data-generation", data: generationInfo(row), transient: true });
      controller.enqueue({ type: "start", messageId: row.messageId });
      for (const chunk of textChunks(row.text)) controller.enqueue(chunk);
    },
    async pull(controller) {
      while (current.status === "streaming") {
        if (Date.now() > deadline) {
          controller.enqueue({ type: "error", errorText: "답변을 이어받지 못했어요. 새로고침해 주세요." });
          controller.close();
          return;
        }
        await sleep(pollMs);
        if (cancelled) return;
        const [next] = await db.select().from(chatGenerations).where(eq(chatGenerations.id, row.id));
        // 방이 지워졌으면 실패로 끝낸다.
        current = next ?? { ...current, status: "failed" };
        if (looksStale(current) && (await expireStaleGenerations(current.roomId)) > 0) current = { ...current, status: "failed" };
        const chunks = textChunks(current.text);
        if (chunks.length) {
          for (const chunk of chunks) controller.enqueue(chunk);
          if (current.status === "streaming") return;
        }
      }
      for (const chunk of endChunks()) controller.enqueue(chunk);
      controller.close();
    },
    cancel() {
      cancelled = true;
    },
  });
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
