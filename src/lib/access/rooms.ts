import "server-only";
import { and, asc, desc, eq, inArray, sql } from "drizzle-orm";
import { z } from "zod";
import { messageChecks, roomClassifications, roomPositions, workVersions } from "@/db/mobile-access";
import { characters, chatGenerations, chatRooms, messages } from "@/db/schema";
import { parseAssistantText } from "@/lib/chat-format";
import { classify } from "@/lib/mobile/safety";
import type { Executor } from "@/lib/points";
import { digest, eligibleWork, MOBILE_POLICY, plainText } from "./works";

/** 기존 웹 방은 이력 검증 작업이 명시적으로 확인한 뒤에만 연다. 미판정 분기는 별도 검증한다. */
export async function classifyRoom(db: Executor, roomId: string, adultSeen: boolean, sceneKey?: string) {
  const [room] = await db
    .select({
      adult: characters.isAdult,
      scene: sql<string | null>`${characters.scenarios}->${chatRooms.scenarioIndex}->>'id'`,
    })
    .from(chatRooms)
    .innerJoin(characters, eq(characters.id, chatRooms.characterId))
    .where(eq(chatRooms.id, roomId))
    .for("share");
  if (!room) return false;
  const seen = adultSeen || room.adult;
  const scenarioKey = !seen && sceneKey && sceneKey === room.scene ? sceneKey : null;
  const [saved] = await db
    .insert(roomClassifications)
    .values({ roomId, adultSeen: seen, scenarioKey })
    .onConflictDoUpdate({
      target: roomClassifications.roomId,
      set: {
        adultSeen: sql`${roomClassifications.adultSeen} or ${seen}`,
        ...(seen ? { memoryDigest: null } : {}),
        ...(scenarioKey ? { scenarioKey: sql`coalesce(${roomClassifications.scenarioKey}, ${scenarioKey})` } : {}),
      },
    })
    .returning({ seen: roomClassifications.adultSeen });
  return saved.seen === adultSeen;
}

const textDigest = (column: typeof messages.content | typeof chatRooms.memoryBook) =>
  sql<string>`encode(sha256(convert_to(${column}, 'UTF8')), 'hex')`;

const validMessage = and(
  eq(messageChecks.messageId, messages.id),
  eq(messageChecks.roomId, messages.roomId),
  eq(messageChecks.policy, MOBILE_POLICY),
  eq(messageChecks.digest, textDigest(messages.content)),
  inArray(messages.role, ["assistant", "user"]),
);

export function projectedText(role: string, text: string) {
  return role === "assistant" ? parseAssistantText(text, { statusWindow: true, completeTagsOnly: true }).body : text;
}

/** 검사기만 호출한다. 검사 중 원문이 바뀐 경우와 다른 방의 식별자는 승인하지 않는다. */
export async function approveMessage(db: Executor, roomId: string, messageId: string, text: string) {
  if (!text.trim()) return false;
  const hash = digest(text);
  const [row] = await db
    .select({ id: messages.id, role: messages.role })
    .from(messages)
    .where(
      and(
        eq(messages.roomId, roomId),
        eq(messages.id, messageId),
        eq(textDigest(messages.content), hash),
        inArray(messages.role, ["user", "assistant"]),
      ),
    )
    .for("share");
  if (!row) return false;
  const body = projectedText(row.role, text);
  if (!body.trim() || classify(body) === "deny") return false;
  await db
    .insert(messageChecks)
    .values({ roomId, messageId, digest: hash, policy: MOBILE_POLICY })
    .onConflictDoUpdate({ target: messageChecks.messageId, set: { roomId, digest: hash, policy: MOBILE_POLICY } });
  return true;
}

/** 출처를 증명하지 못하면 표시하거나 모델에 전달하지 않는다. 메시지 변경·삭제 시 DB에서 무효화한다. */
export async function approveMemory(db: Executor, roomId: string, text: string) {
  if (!text.trim() || classify(text) !== "allow") return false;
  const hash = digest(text);
  const [row] = await db
    .update(roomClassifications)
    .set({ memoryDigest: hash, memoryPolicy: MOBILE_POLICY })
    .where(
      and(
        eq(roomClassifications.roomId, roomId),
        eq(roomClassifications.adultSeen, false),
        sql`exists (select from ${chatRooms} where ${chatRooms.id} = ${roomId} and ${textDigest(chatRooms.memoryBook)} = ${hash})`,
        sql`not exists (select from ${messages} left join ${messageChecks} on ${validMessage}
         where ${messages.roomId} = ${roomId} and ${messageChecks.messageId} is null)`,
      ),
    )
    .returning({ id: roomClassifications.roomId });
  return !!row;
}

const roomFields = {
  roomId: chatRooms.id,
  workId: characters.id,
  versionId: workVersions.id,
  creatorId: characters.creatorId,
  title: sql<string>`${workVersions.source}->>'name'`,
  seq: chatRooms.eventSeq,
  nonCommercial: sql<boolean>`${characters.nonCommercial} or (${workVersions.source}->>'nonCommercial')::boolean`,
};

function rooms(db: Executor, userId: string, roomId?: string, install?: string) {
  return db
    .select({
      ...roomFields,
      activeGeneration: chatGenerations.id,
      anchor: roomPositions.messageId,
      offset: roomPositions.offset,
      positionSeq: roomPositions.seq,
      positionVersion: roomPositions.rev,
      anchorValid: messageChecks.messageId,
    })
    .from(chatRooms)
    .innerJoin(characters, eq(characters.id, chatRooms.characterId))
    .innerJoin(workVersions, eq(workVersions.workId, characters.id))
    .innerJoin(roomClassifications, eq(roomClassifications.roomId, chatRooms.id))
    .leftJoin(chatGenerations, and(eq(chatGenerations.roomId, chatRooms.id), eq(chatGenerations.status, "streaming")))
    .leftJoin(
      roomPositions,
      and(
        eq(roomPositions.userId, userId),
        eq(roomPositions.roomId, chatRooms.id),
        install ? eq(roomPositions.install, install) : sql`false`,
      ),
    )
    .leftJoin(messages, and(eq(messages.id, roomPositions.messageId), eq(messages.roomId, chatRooms.id)))
    .leftJoin(messageChecks, validMessage)
    .where(
      and(
        eq(chatRooms.userId, userId),
        roomId ? eq(chatRooms.id, roomId) : undefined,
        eligibleWork(userId),
        eq(roomClassifications.adultSeen, false),
      ),
    );
}

type Row = Awaited<ReturnType<typeof rooms>>[number];

function project({ anchor, offset, positionSeq, anchorValid, positionVersion, ...room }: Row) {
  const position =
    anchor && anchorValid && offset !== null && positionSeq !== null
      ? { messageId: anchor, offset, seq: positionSeq }
      : null;
  return { ...room, position, positionRev: positionVersion ?? 0 };
}

export async function authorizeRoom(db: Executor, userId: string, roomId: string) {
  if (!z.uuid().safeParse(roomId).success) return null;
  const [row] = await rooms(db, userId, roomId);
  return row && plainText(row.title) ? project(row) : null;
}

export async function recentRooms(db: Executor, userId: string, installId?: string) {
  const rows = await rooms(db, userId, undefined, installId).orderBy(desc(chatRooms.lastMessageAt), desc(chatRooms.id));
  return rows
    .filter((row) => plainText(row.title))
    .map((row) => ({
      roomId: row.roomId,
      title: row.title,
      activeGeneration: row.activeGeneration,
      position: project(row).position,
    }));
}

export async function readRoom(db: Executor, userId: string, roomId: string, installId?: string) {
  const before = await authorizeRoom(db, userId, roomId);
  if (!before) return null;
  const allowed = await db
    .select({
      id: messages.id,
      role: sql<"user" | "assistant">`${messages.role}`,
      text: messages.content,
      version: messageChecks.version,
    })
    .from(messages)
    .innerJoin(messageChecks, validMessage)
    .where(eq(messages.roomId, roomId))
    .orderBy(asc(messages.createdAt), asc(messages.id));
  const [book] = await db
    .select({ text: chatRooms.memoryBook })
    .from(chatRooms)
    .innerJoin(roomClassifications, eq(roomClassifications.roomId, chatRooms.id))
    .where(
      and(
        eq(chatRooms.id, roomId),
        eq(chatRooms.userId, userId),
        eq(roomClassifications.memoryPolicy, MOBILE_POLICY),
        eq(roomClassifications.memoryDigest, textDigest(chatRooms.memoryBook)),
      ),
    );
  const [after] = await rooms(db, userId, roomId, installId);
  if (!after || before.versionId !== after.versionId || before.seq !== after.seq) return null;
  const result = project(after);
  if (!result.position && after.positionVersion && allowed.length) {
    const last = allowed[allowed.length - 1];
    result.position = { messageId: last.id, offset: 0, seq: after.seq };
  }
  return {
    ...result,
    messages: allowed.map((m) => ({ ...m, text: projectedText(m.role, m.text) })),
    memory: book?.text && classify(book.text) === "allow" ? book.text : "",
  };
}

const positionInput = z.strictObject({
  messageId: z.string().min(1).max(128),
  offset: z.int().min(-100000).max(100000),
  seq: z.int().min(0).max(2147483647),
  readSeq: z.int().min(0).max(2147483647),
  foreground: z.boolean(),
  positionRev: z.int().nonnegative().optional(),
});

export async function savePosition(
  db: Executor,
  userId: string,
  roomId: string,
  install: string,
  input: z.input<typeof positionInput>,
) {
  const parsed = positionInput.safeParse(input);
  if (!parsed.success || !z.uuid().safeParse(install).success) return false;
  const { positionRev, ...data } = parsed.data;
  const room = await authorizeRoom(db, userId, roomId);
  if (!room || data.readSeq > room.seq || data.seq > room.seq) return false;
  const [message] = await db
    .select({ id: messages.id })
    .from(messages)
    .innerJoin(messageChecks, validMessage)
    .where(and(eq(messages.id, data.messageId), eq(messages.roomId, roomId)));
  if (!message) return false;
  const [result] = await db
    .insert(roomPositions)
    .values({ ...data, userId, install, roomId })
    .onConflictDoUpdate({
      target: [roomPositions.userId, roomPositions.install, roomPositions.roomId],
      set: {
        ...data,
        readSeq: sql`greatest(${roomPositions.readSeq}, ${data.readSeq})`,
        rev: sql`${roomPositions.rev} + 1`,
        heartbeat: sql`now()`,
      },
      setWhere: and(
        sql`${roomPositions.seq} <= ${data.seq}`,
        positionRev === undefined ? undefined : eq(roomPositions.rev, positionRev),
      ),
    })
    .returning({ rev: roomPositions.rev });
  return !!result;
}
