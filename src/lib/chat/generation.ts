import "server-only";
import { and, eq, isNull, lt, ne, notExists, sql } from "drizzle-orm";
import type { UIMessage, UIMessageChunk } from "ai";
import { db } from "@/db";
import { chatChargeReservations, chatGenerations } from "@/db/schema";
import { recoverChatCharges, staleGeneration, STALE_AFTER_MS, type ChatCharge } from "./charge-recovery";
import { pruneFreeReplies, returnFreeReplies } from "@/lib/free-replies";
import { kstDay } from "@/lib/points";
import type { ChatStreamData, GenerationEnd, GenerationInfo, GenerationKind } from "./generation-types";
export { STALE_AFTER_MS };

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
/** 생성 중 본문 저장·중단 확인 주기 */
export const FLUSH_INTERVAL_MS = 700;
/** 이어보기가 저장된 본문을 다시 읽는 주기 */
export const REPLAY_POLL_MS = 500;

export const FAILED_MESSAGE = "응답을 만들지 못했어요. 잠시 후 다시 시도해 주세요.";

const isStreaming = eq(chatGenerations.status, "streaming");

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
export async function releaseGeneration(id: string, roomId: string) {
  await db.delete(chatGenerations).where(and(
    eq(chatGenerations.id, id), eq(chatGenerations.roomId, roomId), isStreaming, isNull(chatGenerations.chargeId),
  ));
}

/** 유료·보너스 선차감은 예약부터 정리한다. 무료·구버전 생성에는 추측으로 환불을 만들지 않는다. */
export async function expireStaleGenerations(roomId?: string) {
  const recovered = await recoverChatCharges({ roomId });
  const expired = await db.transaction(async (tx) => {
    const rows = await tx
      .update(chatGenerations)
      .set({ status: "failed", finishedAt: new Date() })
      .where(and(isStreaming, isNull(chatGenerations.chargeId), roomId ? eq(chatGenerations.roomId, roomId) : undefined, staleGeneration))
      .returning({ id: chatGenerations.id });
    await returnFreeReplies(tx, rows.map((r) => r.id));
    return rows.length;
  });
  return recovered + expired;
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
export function trackGeneration(charge: ChatCharge, opts: { onStopRequested: () => void; intervalMs?: number }) {
  let text = "";
  let saved = "";
  let stopSeen = false;
  let running: Promise<void> | null = null;

  const tick = async () => {
    try {
      const next = text;
      const where = and(eq(chatGenerations.id, charge.generationId), eq(chatGenerations.roomId, charge.roomId), isStreaming,
        charge.chargeId ? eq(chatGenerations.chargeId, charge.chargeId) : isNull(chatGenerations.chargeId));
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
  await pruneFreeReplies(kstDay());
  await db
    .delete(chatGenerations)
    .where(and(
      ne(chatGenerations.status, "streaming"), lt(chatGenerations.createdAt, sql`now() - interval '1 day'`),
      notExists(db.select({ id: chatChargeReservations.transactionId }).from(chatChargeReservations)
        .where(eq(chatChargeReservations.transactionId, chatGenerations.chargeId))),
    ));
}

/**
 * 생성 기록을 UI 메시지 스트림으로 다시 보낸다 (이어보기).
 * 지금까지 저장된 본문을 한 번에 보내고, 끝날 때까지 다시 읽어 늘어난 만큼 이어 보낸다.
 * 화면(useChat resumeStream)은 첫 start에서 그 답변을 비우고 이 재생으로 다시 채운다 (DefaultChatTransport의 resumeStreamIsReplay).
 * 받는 쪽이 끊으면 더 읽지 않는다 (pull 방식).
 */
export function replayGeneration(
  row: GenerationRow,
  opts: { pollMs?: number; deadlineMs?: number; canReplay?: () => Promise<boolean>; readBalance?: () => Promise<number> } = {},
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
    // 구버전 실패·방 삭제 등 사용 취소 여부가 확인되지 않은 경우도 있다.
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
        const next = await getGeneration(row.roomId, row.id);
        if (opts.canReplay && !(await opts.canReplay())) {
          if (!cancelled) controller.close();
          return;
        }
        // 방이 지워졌으면 실패로 끝낸다.
        current = next ?? { ...current, status: "failed" };
        if (looksStale(current)) {
          await expireStaleGenerations(current.roomId);
          current = (await getGeneration(row.roomId, row.id)) ?? { ...current, status: "failed" };
        }
        const chunks = textChunks(current.text);
        if (chunks.length) {
          for (const chunk of chunks) controller.enqueue(chunk);
          if (current.status === "streaming") return;
        }
      }
      if (current.refunded && opts.readBalance) {
        controller.enqueue({ type: "data-balance", data: await opts.readBalance(), transient: true });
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
