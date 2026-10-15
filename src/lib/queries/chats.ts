import "server-only";
import { and, asc, desc, eq, sql } from "drizzle-orm";
import { connection } from "next/server";
import { db } from "@/db";
import { characters, chatRooms, messages, personas } from "@/db/schema";

const characterImage = sql<string | null>`${characters.images}->0->>'url'`;

export async function getRecentRooms(userId: string, limit = 20) {
  await connection();
  return db
    .select({
      id: chatRooms.id,
      title: chatRooms.title,
      characterId: characters.id,
      characterName: characters.name,
      characterImage,
      lastMessageAt: chatRooms.lastMessageAt,
      messageCount: chatRooms.messageCount,
    })
    .from(chatRooms)
    .innerJoin(characters, eq(characters.id, chatRooms.characterId))
    .where(eq(chatRooms.userId, userId))
    .orderBy(desc(chatRooms.lastMessageAt))
    .limit(limit);
}

/** 채팅 목록: 방마다 마지막 메시지 미리보기 포함 */
export async function listRooms(userId: string) {
  await connection();
  const lastMessage = sql<string | null>`(
    select ${messages.content} from ${messages}
    where ${messages.roomId} = ${chatRooms.id}
    order by ${messages.createdAt} desc limit 1
  )`;
  return db
    .select({
      id: chatRooms.id,
      title: chatRooms.title,
      characterId: characters.id,
      characterName: characters.name,
      characterImage,
      lastMessageAt: chatRooms.lastMessageAt,
      messageCount: chatRooms.messageCount,
      lastMessage,
    })
    .from(chatRooms)
    .innerJoin(characters, eq(characters.id, chatRooms.characterId))
    .where(eq(chatRooms.userId, userId))
    .orderBy(desc(chatRooms.lastMessageAt));
}

export async function getRoomForUser(roomId: string, userId: string) {
  await connection();
  if (!/^[0-9a-f-]{36}$/i.test(roomId)) return null;
  const [room] = await db
    .select()
    .from(chatRooms)
    .where(and(eq(chatRooms.id, roomId), eq(chatRooms.userId, userId)));
  return room ?? null;
}

export async function getRoomMessages(roomId: string) {
  await connection();
  return db.select().from(messages).where(eq(messages.roomId, roomId)).orderBy(asc(messages.createdAt), asc(messages.id));
}

export async function listCharacterRooms(userId: string, characterId: string) {
  await connection();
  return db
    .select({
      id: chatRooms.id,
      title: chatRooms.title,
      lastMessageAt: chatRooms.lastMessageAt,
      messageCount: chatRooms.messageCount,
      scenarioIndex: chatRooms.scenarioIndex,
    })
    .from(chatRooms)
    .where(and(eq(chatRooms.userId, userId), eq(chatRooms.characterId, characterId)))
    .orderBy(desc(chatRooms.lastMessageAt));
}

export async function listPersonas(userId: string) {
  await connection();
  return db.select().from(personas).where(eq(personas.userId, userId)).orderBy(desc(personas.isDefault), asc(personas.createdAt));
}
