"use server";

import { and, asc, desc, eq, gte, sql } from "drizzle-orm";
import { refresh } from "next/cache";
import { redirect } from "next/navigation";
import { nanoid } from "nanoid";
import { z } from "zod";
import { db } from "@/db";
import { chatRooms, messages, personas } from "@/db/schema";
import { fail, ok, type ActionResult } from "@/lib/actions/result";
import { canViewCharacter, getCharacter } from "@/lib/queries/characters";
import { getRoomForUser } from "@/lib/queries/chats";
import { getCurrentUser } from "@/lib/session";

const uuid = z.string().uuid();
const messageId = z.string().regex(/^[\w-]{1,64}$/);

/** 캐릭터와 대화 시작: 기존 방이 있으면 이어가고, newRoom이면 새 방을 만든다. */
export async function startChat(formData: FormData) {
  const characterId = String(formData.get("characterId") ?? "");
  const scenarioIndex = Number(formData.get("scenarioIndex") ?? 0);
  const newRoom = formData.get("newRoom") === "1";
  const current = await getCurrentUser();
  if (!current) redirect(`/login?next=${encodeURIComponent(`/character/${characterId}`)}`);

  const character = await getCharacter(characterId);
  if (!character || !canViewCharacter(character, current)) redirect("/");

  if (!newRoom) {
    const [existing] = await db
      .select({ id: chatRooms.id })
      .from(chatRooms)
      .where(and(eq(chatRooms.userId, current.id), eq(chatRooms.characterId, character.id)))
      .orderBy(desc(chatRooms.lastMessageAt))
      .limit(1);
    if (existing) redirect(`/chat/${existing.id}`);
  }

  const index = Number.isInteger(scenarioIndex) && scenarioIndex >= 0 && scenarioIndex < character.scenarios.length ? scenarioIndex : 0;
  const [{ count }] = await db
    .select({ count: sql<number>`count(*)::int` })
    .from(chatRooms)
    .where(and(eq(chatRooms.userId, current.id), eq(chatRooms.characterId, character.id)));
  const [room] = await db
    .insert(chatRooms)
    .values({
      userId: current.id,
      characterId: character.id,
      scenarioIndex: index,
      title: count > 0 ? `${character.name} #${count + 1}` : "",
      modelId: character.recommendedModel,
    })
    .returning({ id: chatRooms.id });
  redirect(`/chat/${room.id}`);
}

async function ownedRoom(roomId: string) {
  const current = await getCurrentUser();
  if (!current) return { error: "로그인이 필요합니다" } as const;
  if (!uuid.safeParse(roomId).success) return { error: "잘못된 요청입니다" } as const;
  const room = await getRoomForUser(roomId, current.id);
  if (!room) return { error: "대화방을 찾을 수 없습니다" } as const;
  return { room, current } as const;
}

const settingsSchema = z.object({
  title: z.string().trim().max(40).optional(),
  userNote: z.string().max(2000).optional(),
  personaId: uuid.nullable().optional(),
  modelId: z.string().max(100).nullable().optional(),
});

export async function updateRoomSettings(roomId: string, input: z.input<typeof settingsSchema>): Promise<ActionResult> {
  const owned = await ownedRoom(roomId);
  if ("error" in owned) return fail(owned.error!);
  const parsed = settingsSchema.safeParse(input);
  if (!parsed.success) return fail(parsed.error.issues[0]?.message ?? "잘못된 입력입니다");
  if (parsed.data.personaId) {
    const [p] = await db
      .select({ id: personas.id })
      .from(personas)
      .where(and(eq(personas.id, parsed.data.personaId), eq(personas.userId, owned.current.id)));
    if (!p) return fail("페르소나를 찾을 수 없습니다");
  }
  await db.update(chatRooms).set(parsed.data).where(eq(chatRooms.id, roomId));
  refresh();
  return ok(undefined);
}

export async function deleteChatRoom(roomId: string) {
  const owned = await ownedRoom(roomId);
  if ("error" in owned) return fail(owned.error!);
  await db.delete(chatRooms).where(eq(chatRooms.id, roomId));
  redirect(`/character/${owned.room.characterId}`);
}

/** 메시지 내용 수정 (사용자·캐릭터 메시지 모두) */
export async function editMessage(roomId: string, id: string, content: string): Promise<ActionResult> {
  const owned = await ownedRoom(roomId);
  if ("error" in owned) return fail(owned.error!);
  const text = content.trim();
  if (!messageId.safeParse(id).success || !text || text.length > 8000) return fail("잘못된 입력입니다");
  const [msg] = await db.select().from(messages).where(and(eq(messages.id, id), eq(messages.roomId, roomId)));
  if (!msg) return fail("메시지를 찾을 수 없습니다");
  const variants = msg.variants.length ? msg.variants.map((v) => (v === msg.content ? text : v)) : [];
  await db.update(messages).set({ content: text, variants }).where(eq(messages.id, id));
  return ok(undefined);
}

/** 해당 메시지부터 이후 대화를 모두 지운다 (되감기). */
export async function deleteMessagesFrom(roomId: string, id: string): Promise<ActionResult> {
  const owned = await ownedRoom(roomId);
  if ("error" in owned) return fail(owned.error!);
  if (!messageId.safeParse(id).success) return fail("잘못된 요청입니다");
  const [msg] = await db.select().from(messages).where(and(eq(messages.id, id), eq(messages.roomId, roomId)));
  if (!msg) return fail("메시지를 찾을 수 없습니다");
  await db.delete(messages).where(and(eq(messages.roomId, roomId), gte(messages.createdAt, msg.createdAt)));
  await db
    .update(chatRooms)
    .set({ messageCount: sql`(select count(*)::int from ${messages} where ${messages.roomId} = ${roomId})` })
    .where(eq(chatRooms.id, roomId));
  return ok(undefined);
}

/** 재생성 후보 중 하나를 현재 답변으로 고른다. */
export async function selectVariant(roomId: string, id: string, index: number): Promise<ActionResult<{ content: string }>> {
  const owned = await ownedRoom(roomId);
  if ("error" in owned) return fail(owned.error!);
  const [msg] = await db.select().from(messages).where(and(eq(messages.id, id), eq(messages.roomId, roomId)));
  if (!msg || msg.role !== "assistant") return fail("메시지를 찾을 수 없습니다");
  const content = msg.variants[index];
  if (content === undefined) return fail("잘못된 요청입니다");
  await db.update(messages).set({ content }).where(eq(messages.id, id));
  return ok({ content });
}

/** 이 메시지까지의 대화를 복사해 새 대화방을 만든다. */
export async function branchRoom(roomId: string, id: string): Promise<ActionResult<{ roomId: string }>> {
  const owned = await ownedRoom(roomId);
  if ("error" in owned) return fail(owned.error!);
  const all = await db.select().from(messages).where(eq(messages.roomId, roomId)).orderBy(asc(messages.createdAt), asc(messages.id));
  const cut = all.findIndex((m) => m.id === id);
  if (cut < 0) return fail("메시지를 찾을 수 없습니다");
  const source = owned.room;
  const [room] = await db
    .insert(chatRooms)
    .values({
      userId: source.userId,
      characterId: source.characterId,
      scenarioIndex: source.scenarioIndex,
      personaId: source.personaId,
      userNote: source.userNote,
      modelId: source.modelId,
      title: `${source.title || "대화"} (분기)`.slice(0, 40),
      messageCount: cut + 1,
    })
    .returning({ id: chatRooms.id });
  const base = Date.now() - (cut + 1) * 1000;
  await db.insert(messages).values(
    all.slice(0, cut + 1).map((m, i) => ({
      id: `m_${nanoid(18)}`,
      roomId: room.id,
      role: m.role,
      content: m.content,
      variants: m.variants,
      meta: m.meta,
      // 복사본은 사용량 집계(무료 한도)에서 빠지도록 모델 정보를 비운다.
      modelId: null,
      cost: 0,
      // 원본 순서를 유지하면서 분기 시점에 맞춘다.
      createdAt: new Date(base + i * 1000),
    })),
  );
  return ok({ roomId: room.id });
}
