"use server";

import { and, desc, eq } from "drizzle-orm";
import { after } from "next/server";
import { z } from "zod";
import { db } from "@/db";
import { chatRooms, messages, roomMemories } from "@/db/schema";
import { fail, ok, type ActionResult } from "@/lib/actions/result";
import { resolvePersona } from "@/lib/chat/context";
import {
  backfillMemoryChunks,
  getMemoriesByIds,
  memoryCount,
  reembedMemory,
  refreshMemoryBook,
  resummarizeMemory,
  searchMemories,
} from "@/lib/chat/memory";
import { MEMORY_SORTS } from "@/lib/chat/options";
import { MEMORY_BOOK_MAX, MEMORY_CHUNK_MAX_CHARS } from "@/lib/config";
import { hasActivePass } from "@/lib/passes";
import { getCharacter } from "@/lib/queries/characters";
import { getRoomForUser } from "@/lib/queries/chats";
import { getCurrentUser } from "@/lib/session";
import { allowFeature } from "@/lib/rate-limit";

/*
 * 메모리북·세부기억 패널 서버 액션.
 */

const uuid = z.string().uuid();

async function ownedRoom(roomId: string) {
  const current = await getCurrentUser();
  if (!current) return { error: "로그인이 필요합니다" } as const;
  if (!uuid.safeParse(roomId).success) return { error: "잘못된 요청입니다" } as const;
  const room = await getRoomForUser(roomId, current.id);
  if (!room) return { error: "대화방을 찾을 수 없습니다" } as const;
  return { room, current } as const;
}

async function roomNames(room: NonNullable<Awaited<ReturnType<typeof getRoomForUser>>>, fallbackName: string) {
  const [persona, character] = await Promise.all([resolvePersona(room, fallbackName), getCharacter(room.characterId)]);
  return { user: persona.name, char: character?.name ?? "캐릭터", cast: character?.cast ?? [] };
}

export type MemoryItem = { id: string; content: string; startAt: string; endAt: string; updatedAt: string };

const toItem = (m: typeof roomMemories.$inferSelect): MemoryItem => ({
  id: m.id,
  content: m.content,
  startAt: m.startAt.toISOString(),
  endAt: m.endAt.toISOString(),
  updatedAt: m.updatedAt.toISOString(),
});

// ── 메모리북 ────────────────────────────────────────────────────────────

/** 메모리북 현재 내용 */
export async function getMemoryBook(roomId: string): Promise<ActionResult<{ memoryBook: string; auto: boolean; until: string | null }>> {
  const owned = await ownedRoom(roomId);
  if ("error" in owned) return fail(owned.error!);
  return ok({
    memoryBook: owned.room.memoryBook,
    auto: owned.room.memoryBookAuto,
    until: owned.room.memoryBookUntil?.toISOString() ?? null,
  });
}

/** 메모리북 직접 수정 */
export async function saveMemoryBook(roomId: string, text: string): Promise<ActionResult> {
  const owned = await ownedRoom(roomId);
  if ("error" in owned) return fail(owned.error!);
  if (typeof text !== "string" || text.length > MEMORY_BOOK_MAX) return fail(`메모리북은 ${MEMORY_BOOK_MAX.toLocaleString()}자까지 쓸 수 있어요`);
  await db.update(chatRooms).set({ memoryBook: text.trim() }).where(eq(chatRooms.id, roomId));
  return ok(undefined);
}

/** 지금 요약: 마지막 요약 이후 대화를 메모리북에 반영한다. */
export async function summarizeMemoryBookNow(roomId: string): Promise<ActionResult<{ memoryBook: string; updated: boolean }>> {
  const owned = await ownedRoom(roomId);
  if ("error" in owned) return fail(owned.error!);
  try {
    const names = await roomNames(owned.room, owned.current.name);
    const updated = await refreshMemoryBook(owned.room, names, true);
    const [fresh] = await db.select({ memoryBook: chatRooms.memoryBook }).from(chatRooms).where(eq(chatRooms.id, roomId));
    return ok({ memoryBook: fresh?.memoryBook ?? owned.room.memoryBook, updated });
  } catch (err) {
    console.error("[memory] summarize now failed", err);
    return fail("요약하지 못했어요. 잠시 후 다시 시도해 주세요.");
  }
}

// ── 세부기억 ────────────────────────────────────────────────────────────

/** 세부기억 켜기/끄기. 켜면 지금까지의 대화를 뒤에서 기억 조각으로 정리한다. */
export async function setDetailedMemory(roomId: string, enabled: boolean): Promise<ActionResult<{ backfilling: boolean }>> {
  const owned = await ownedRoom(roomId);
  if ("error" in owned) return fail(owned.error!);
  if (enabled && !(await hasActivePass(owned.current.id, "memory_plus"))) {
    return fail("세부기억은 메모리+ 이용권이 있어야 켤 수 있어요");
  }
  await db.update(chatRooms).set({ detailedMemory: enabled }).where(eq(chatRooms.id, roomId));
  if (!enabled) return ok({ backfilling: false });
  const names = await roomNames(owned.room, owned.current.name);
  after(async () => {
    try {
      await backfillMemoryChunks(roomId, names);
    } catch (err) {
      console.error("[memory] backfill failed", err);
    }
  });
  return ok({ backfilling: true });
}

const listSchema = z.object({
  query: z.string().trim().max(100).optional(),
  sort: z.enum(MEMORY_SORTS.map((s) => s.value) as ["latest", "oldest", "relevance"]).default("latest"),
});

/** 전체 기억 목록 */
export async function listMemories(
  roomId: string,
  input: z.input<typeof listSchema>,
): Promise<ActionResult<{ items: MemoryItem[]; total: number }>> {
  const owned = await ownedRoom(roomId);
  if ("error" in owned) return fail(owned.error!);
  const parsed = listSchema.safeParse(input);
  if (!parsed.success) return fail("잘못된 요청입니다");
  const [items, total] = await Promise.all([searchMemories(roomId, parsed.data), memoryCount(roomId)]);
  return ok({ items: items.map(toItem), total });
}

/** 방금 적용된 기억: 마지막 캐릭터 답변이 불러온 조각 */
export async function getAppliedMemories(roomId: string): Promise<ActionResult<MemoryItem[]>> {
  const owned = await ownedRoom(roomId);
  if ("error" in owned) return fail(owned.error!);
  const [last] = await db
    .select({ ids: messages.appliedMemoryIds })
    .from(messages)
    .where(and(eq(messages.roomId, roomId), eq(messages.role, "assistant")))
    .orderBy(desc(messages.createdAt), desc(messages.id))
    .limit(1);
  const rows = await getMemoriesByIds(roomId, last?.ids ?? []);
  return ok(rows.sort((a, b) => a.endAt.getTime() - b.endAt.getTime()).map(toItem));
}

export async function updateMemory(roomId: string, id: string, content: string): Promise<ActionResult> {
  const owned = await ownedRoom(roomId);
  if ("error" in owned) return fail(owned.error!);
  if (!(await allowFeature(owned.current.id, "memory"))) return fail("기억을 너무 자주 고치고 있어요. 잠시 후 다시 시도해 주세요");
  const text = typeof content === "string" ? content.trim() : "";
  if (!uuid.safeParse(id).success || !text) return fail("내용을 입력하세요");
  if (text.length > MEMORY_CHUNK_MAX_CHARS * 2) return fail(`기억 하나는 ${(MEMORY_CHUNK_MAX_CHARS * 2).toLocaleString()}자까지 쓸 수 있어요`);
  const [row] = await db
    .select({ id: roomMemories.id })
    .from(roomMemories)
    .where(and(eq(roomMemories.id, id), eq(roomMemories.roomId, roomId)));
  if (!row) return fail("기억을 찾을 수 없습니다");
  await reembedMemory(roomId, id, text);
  return ok(undefined);
}

export async function deleteMemory(roomId: string, id: string): Promise<ActionResult> {
  const owned = await ownedRoom(roomId);
  if ("error" in owned) return fail(owned.error!);
  if (!uuid.safeParse(id).success) return fail("잘못된 요청입니다");
  await db.delete(roomMemories).where(and(eq(roomMemories.id, id), eq(roomMemories.roomId, roomId)));
  return ok(undefined);
}

/** 해당 구간 대화로 다시 요약 */
export async function resummarizeMemoryItem(roomId: string, id: string): Promise<ActionResult<{ content: string }>> {
  const owned = await ownedRoom(roomId);
  if ("error" in owned) return fail(owned.error!);
  if (!(await allowFeature(owned.current.id, "summarize"))) return fail("재요약을 너무 자주 쓰고 있어요. 잠시 후 다시 시도해 주세요");
  if (!uuid.safeParse(id).success) return fail("잘못된 요청입니다");
  try {
    const names = await roomNames(owned.room, owned.current.name);
    const content = await resummarizeMemory(roomId, id, names);
    if (!content) return fail("이 구간의 대화가 남아 있지 않아 다시 요약할 수 없어요");
    return ok({ content });
  } catch (err) {
    console.error("[memory] resummarize failed", err);
    return fail("다시 요약하지 못했어요. 잠시 후 다시 시도해 주세요.");
  }
}
