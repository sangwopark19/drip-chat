import "server-only";
import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import { chatRooms, user } from "@/db/schema";
import { authorizeRoom } from "@/lib/access";
import { MEMORY_CHUNKS_BASE, MEMORY_CHUNK_MAX_CHARS } from "@/lib/config";
import { clipToChars, keywordScore, memoryQuery } from "@/lib/chat/memory-text";
import { memoryExtraCost } from "@/lib/chat/pricing";
import { activePasses } from "@/lib/passes";
import type { Executor } from "@/lib/points";
import { lockFamily, type Principal } from "./auth/session";
import { mobileGate } from "./auth/consent";
import { classify } from "./safety";

export const memoryChange = z.strictObject({ enabled: z.boolean(), webExtra: z.int().nonnegative() });

export async function memoryStatus(tx: Executor, uid: string, id: string) {
  const [room] = await tx
    .select({ enabled: chatRooms.detailedMemory, chunks: chatRooms.memoryChunks })
    .from(chatRooms)
    .where(and(eq(chatRooms.id, id), eq(chatRooms.userId, uid)));
  if (!room) return null;
  const now = new Date();
  const active = (await activePasses(uid, now, tx)).some((p) => p.kind === "memory_plus" && p.startsAt <= now);
  return { enabled: room.enabled, active, webExtra: memoryExtraCost(room.chunks) };
}

export async function changeMemory(p: Principal, id: string, change: z.infer<typeof memoryChange>) {
  const uid = p.userId;
  if (!uid || p.scope !== "member") return "restricted";
  return db.transaction(async (tx) => {
    await tx.select({ id: user.id }).from(user).where(eq(user.id, uid)).for("update");
    if (!(await lockFamily(tx, p))) return "expired";
    await tx
      .select({ id: chatRooms.id })
      .from(chatRooms)
      .where(and(eq(chatRooms.id, id), eq(chatRooms.userId, uid)))
      .for("update");
    const room = await authorizeRoom(tx, uid, id);
    if (!room) return "unavailable";
    if (room.activeGeneration) return "stale";
    const state = await memoryStatus(tx, uid, id);
    if (!state || state.webExtra !== change.webExtra) return "stale";
    if (change.enabled) {
      if (!state.active) return "stale";
      const gate = await mobileGate(tx, uid, "chat_memory", p.platform);
      if (gate) return gate;
    }
    await tx
      .update(chatRooms)
      .set({ detailedMemory: change.enabled })
      .where(and(eq(chatRooms.id, id), eq(chatRooms.userId, uid)));
    return null;
  });
}

type Line = { role: string; text: string };
// readRoom이 현재 본문과 승인 해시를 대조한 메시지만 받는다. 웹 요약·첨부·후보를 가져오지 않는다.
export function mobileHistory(lines: Line[], instruction: string, detailed: boolean) {
  const recent = lines.slice(-20);
  if (!detailed || recent.length === lines.length) return recent;
  const query = memoryQuery([
    ...recent.map((m) => ({ role: m.role, content: m.text })),
    ...(instruction ? [{ role: "user", content: instruction }] : []),
  ]);
  const earlier = lines
    .slice(0, -20)
    .map(({ role, text }, index) => {
      const excerpt = clipToChars(text, MEMORY_CHUNK_MAX_CHARS);
      return { role, text: excerpt, index, score: keywordScore(query, excerpt) };
    })
    .filter((m) => m.score > 0 && classify(m.text) === "allow")
    .sort((a, b) => b.score - a.score || b.index - a.index)
    .slice(0, MEMORY_CHUNKS_BASE)
    .sort((a, b) => a.index - b.index)
    .map(({ role, text }) => ({ role, text }));
  return [...earlier, ...recent];
}
