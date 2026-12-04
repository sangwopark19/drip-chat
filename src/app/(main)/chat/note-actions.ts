"use server";

import { and, count, eq } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import { chatRooms, userNotes } from "@/db/schema";
import { fail, ok, type ActionResult } from "@/lib/actions/result";
import { resolvePersona } from "@/lib/chat/context";
import { summarizeForUserNote } from "@/lib/chat/memory";
import { USER_NOTE_EXTENDED_MAX, USER_NOTE_MAX, USER_NOTE_TITLE_MAX, USER_NOTES_MAX } from "@/lib/config";
import { getCharacter } from "@/lib/queries/characters";
import { getRoomForUser, listUserNotes } from "@/lib/queries/chats";
import { getCurrentUser } from "@/lib/session";
import { allowFeature } from "@/lib/rate-limit";

/*
 * 유저노트 라이브러리 서버 액션.
 * 노트는 이 캐릭터 전용(characterId) 또는 공용(null)이고, 방마다 하나를 골라 적용한다(chatRooms.userNoteId).
 */

const uuid = z.string().uuid();

export type UserNoteItem = {
  id: string;
  characterId: string | null;
  title: string;
  content: string;
  extended: boolean;
  updatedAt: string;
};

const toItem = (n: typeof userNotes.$inferSelect): UserNoteItem => ({
  id: n.id,
  characterId: n.characterId,
  title: n.title,
  content: n.content,
  extended: n.extended,
  updatedAt: n.updatedAt.toISOString(),
});

export async function getUserNotes(characterId: string): Promise<ActionResult<UserNoteItem[]>> {
  const current = await getCurrentUser();
  if (!current) return fail("로그인이 필요합니다");
  if (!uuid.safeParse(characterId).success) return fail("잘못된 요청입니다");
  const rows = await listUserNotes(current.id, characterId);
  return ok(rows.map(toItem));
}

const noteSchema = z.object({
  id: uuid.optional(),
  /** 이 캐릭터 전용이면 캐릭터 ID, 공용이면 null */
  characterId: uuid.nullable(),
  title: z.string().trim().min(1, "제목을 입력하세요").max(USER_NOTE_TITLE_MAX, `제목은 ${USER_NOTE_TITLE_MAX}자까지 쓸 수 있어요`),
  content: z.string().trim().min(1, "내용을 입력하세요").max(USER_NOTE_EXTENDED_MAX, `내용은 ${USER_NOTE_EXTENDED_MAX.toLocaleString()}자까지 쓸 수 있어요`),
  extended: z.boolean(),
});

/** 노트 추가·수정. 내용이 기본 길이 이하면 확장을 자동으로 끈다. */
export async function saveUserNote(input: z.input<typeof noteSchema>): Promise<ActionResult<UserNoteItem>> {
  const current = await getCurrentUser();
  if (!current) return fail("로그인이 필요합니다");
  const parsed = noteSchema.safeParse(input);
  if (!parsed.success) return fail(parsed.error.issues[0]?.message ?? "잘못된 입력입니다");
  const { id, characterId, title, content } = parsed.data;
  if (!parsed.data.extended && content.length > USER_NOTE_MAX) {
    return fail(`기본 유저노트는 ${USER_NOTE_MAX.toLocaleString()}자까지예요. 더 쓰려면 확장을 켜 주세요.`);
  }
  // 기본 길이 안이면 확장(추가 차감)을 자동으로 해제한다.
  const extended = parsed.data.extended && content.length > USER_NOTE_MAX;

  if (characterId) {
    const character = await getCharacter(characterId);
    if (!character) return fail("캐릭터를 찾을 수 없습니다");
  }

  if (id) {
    const [row] = await db
      .update(userNotes)
      .set({ characterId, title, content, extended })
      .where(and(eq(userNotes.id, id), eq(userNotes.userId, current.id)))
      .returning();
    if (!row) return fail("유저노트를 찾을 수 없습니다");
    // 다른 캐릭터 방에 적용돼 있던 노트를 이 캐릭터 전용으로 바꾸면 그 방에서는 해제한다.
    if (characterId) {
      const rooms = await db
        .select({ id: chatRooms.id, characterId: chatRooms.characterId })
        .from(chatRooms)
        .where(and(eq(chatRooms.userId, current.id), eq(chatRooms.userNoteId, id)));
      for (const r of rooms.filter((r) => r.characterId !== characterId)) {
        await db.update(chatRooms).set({ userNoteId: null }).where(eq(chatRooms.id, r.id));
      }
    }
    return ok(toItem(row));
  }

  const [{ value: total }] = await db.select({ value: count() }).from(userNotes).where(eq(userNotes.userId, current.id));
  if (total >= USER_NOTES_MAX) return fail(`유저노트는 ${USER_NOTES_MAX}개까지 만들 수 있어요`);
  const [row] = await db.insert(userNotes).values({ userId: current.id, characterId, title, content, extended }).returning();
  return ok(toItem(row));
}

export async function deleteUserNote(id: string): Promise<ActionResult> {
  const current = await getCurrentUser();
  if (!current) return fail("로그인이 필요합니다");
  if (!uuid.safeParse(id).success) return fail("잘못된 요청입니다");
  const removed = await db
    .delete(userNotes)
    .where(and(eq(userNotes.id, id), eq(userNotes.userId, current.id)))
    .returning({ id: userNotes.id });
  if (!removed.length) return fail("유저노트를 찾을 수 없습니다");
  return ok(undefined);
}

/** "대화 요약으로 작성": 지금까지의 대화를 보조 모델로 정리해 노트 내용 초안을 만든다. */
export async function summarizeRoomForNote(roomId: string, extended: boolean): Promise<ActionResult<{ text: string }>> {
  const current = await getCurrentUser();
  if (!current) return fail("로그인이 필요합니다");
  if (!uuid.safeParse(roomId).success) return fail("잘못된 요청입니다");
  const room = await getRoomForUser(roomId, current.id);
  if (!room) return fail("대화방을 찾을 수 없습니다");
  if (room.messageCount < 2) return fail("요약할 대화가 아직 부족해요");
  if (!(await allowFeature(current.id, "summarize"))) return fail("대화 요약을 너무 자주 쓰고 있어요. 잠시 후 다시 시도해 주세요");
  try {
    const [persona, character] = await Promise.all([resolvePersona(room, current.name), getCharacter(room.characterId)]);
    const text = await summarizeForUserNote(
      roomId,
      { user: persona.name, char: character?.name ?? "캐릭터", cast: character?.cast ?? [] },
      extended ? USER_NOTE_EXTENDED_MAX : USER_NOTE_MAX,
    );
    if (!text) return fail("요약할 대화가 아직 부족해요");
    return ok({ text });
  } catch (err) {
    console.error("[user-note] summarize failed", err);
    return fail("요약하지 못했어요. 잠시 후 다시 시도해 주세요.");
  }
}
