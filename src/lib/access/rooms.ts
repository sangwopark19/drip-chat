import { currentRoomMode } from "@/lib/chat/room-mode";
import "server-only";
import { attachArt } from "@/lib/access/reviewed-art";
import { and, asc, desc, eq, inArray, sql } from "drizzle-orm";
import { z } from "zod";
import { messageChecks, roomClassifications, roomPositions, workVersions } from "@/db/mobile-access";
import { characters, chatGenerations, chatRooms, messages, personas, type CastMember, type CharacterChatSettings, type CharacterImage, type StartingScenario } from "@/db/schema";
import { roomLine } from "@/lib/chat-list";
import { storyStart } from "@/lib/chat/story-start";
import { roomReaderWord } from "@/lib/reader-word";
import { appText } from "@/lib/mobile/reader-text";
import { queueRoomFiles } from "@/lib/storage-cleanup";
import { templateShowsImages } from "@/lib/system-template";
import { parseAssistantText } from "@/lib/chat-format";
import { classify } from "@/lib/mobile/safety";
import { publicCommands } from "@/lib/chat-commands";
import { approvedIllustrations, approvedOpening, selectedScene } from "@/lib/mobile/reader-scene";
import { mobileCommands } from "@/lib/mobile/turn-context";
import { mobileStatus } from "@/lib/mobile/status-window";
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
  adminTest: chatRooms.adminTest,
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
        eq(chatRooms.userId, userId), currentRoomMode(userId),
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
  const rows = (await rooms(db, userId, undefined, installId).orderBy(desc(chatRooms.lastMessageAt), desc(chatRooms.id)))
    .filter((row) => plainText(row.title));
  const previews = await roomPreviews(db, rows.map((row) => row.roomId));
  return rows.map((row) => ({
    roomId: row.roomId,
    workId: row.workId,
    title: row.title,
    activeGeneration: row.activeGeneration,
    position: project(row).position,
    ...previews.get(row.roomId),
  }));
}

/** 채팅 목록의 편집에서 고른 본인 방을 지운다. 웹과 같이 파일은 정기 작업이 저장소에서 지운다. 지운 수를 돌려준다. */
export async function deleteRooms(db: Executor, userId: string, ids: string[]) {
  const visible = await db.select({ id: chatRooms.id }).from(chatRooms)
    .where(and(eq(chatRooms.userId, userId), currentRoomMode(userId), inArray(chatRooms.id, ids)));
  await queueRoomFiles(db, userId, visible.map(r => r.id));
  const removed = await db.delete(chatRooms).where(and(eq(chatRooms.userId, userId), currentRoomMode(userId), inArray(chatRooms.id, ids))).returning({ id: chatRooms.id });
  return removed.length;
}

/** 목록의 장면 이름·시각·마지막 한 줄. 검사를 통과한 메시지에서만 고르고 웹 채팅 목록과 같은 규칙으로 줄인다. */
async function roomPreviews(db: Executor, ids: string[]) {
  if (!ids.length) return new Map<string, { scene?: string; lastAt?: string; last?: ReturnType<typeof roomLine> }>();
  const last = db
    .select({ role: messages.role, content: messages.content })
    .from(messages)
    .innerJoin(messageChecks, validMessage)
    .where(eq(messages.roomId, chatRooms.id))
    .orderBy(desc(messages.createdAt), desc(messages.id))
    .limit(1)
    .as("last");
  const rows = await db
    .select({
      roomId: chatRooms.id,
      at: chatRooms.lastMessageAt,
      sceneKey: roomClassifications.scenarioKey,
      alias: roomClassifications.alias,
      ...storyStart,
      title: sql<string>`${workVersions.source}->>'name'`,
      scenes: sql<StartingScenario[] | null>`${workVersions.source}->'scenarios'`,
      cast: sql<CastMember[] | null>`${workVersions.source}->'cast'`,
      role: last.role,
      content: last.content,
    })
    .from(chatRooms)
    .innerJoin(roomClassifications, eq(roomClassifications.roomId, chatRooms.id))
    .innerJoin(workVersions, and(eq(workVersions.workId, chatRooms.characterId), eq(workVersions.active, true)))
    .leftJoinLateral(last, sql`true`)
    .where(inArray(chatRooms.id, ids));
  return new Map(rows.map((row) => {
    const names = { user: row.alias ?? roomReaderWord(row), char: row.title };
    const scene = approvedOpening(selectedScene(row.scenes, row.sceneKey), row.title, names.user, row.cast ?? [])?.title;
    const line = row.content
      ? roomLine(projectedText(row.role ?? "", row.content), row.role, { cast: row.cast, characterName: row.title, statusWindow: true, names })
      : undefined;
    return [row.roomId, {
      ...(scene?.trim() && { scene }),
      ...(row.at && { lastAt: row.at.toISOString() }),
      ...(line?.line && appText(line.line) && { last: line }),
    }];
  }));
}

export async function readRoom(db: Executor, userId: string, roomId: string, installId?: string, regenerateId?: string) {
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
  // 기억이 승인되지 않은 방에서도 상태창은 승인된 작품 판과 검사를 통과한 답변만으로 계산한다.
  const [book] = await db
    .select({
      text: sql<string | null>`case when ${roomClassifications.memoryPolicy} = ${MOBILE_POLICY}
        and ${roomClassifications.memoryDigest} = ${textDigest(chatRooms.memoryBook)} then ${chatRooms.memoryBook} end`,
      settings: sql<CharacterChatSettings | undefined>`${workVersions.source}->'chatSettings'`,
      // 방 조회에서만 읽는다. 웹과 같은 우선순위로 본인 페르소나 이름, 기본 이름, 방 호칭만 선택하고, 없으면 독자를 부르는 말을 쓴다.
      scenes: sql<StartingScenario[]>`${workVersions.source}->'scenarios'`,
      cast: installId ? sql<CastMember[]>`${workVersions.source}->'cast'` : sql<null>`null`,
      images: installId ? sql<CharacterImage[]>`${workVersions.source}->'images'` : sql<null>`null`,
      imagesEnabled: chatRooms.imagesEnabled,
      template: sql<string>`${workVersions.source}->>'systemTemplate'`,
      sceneKey: roomClassifications.scenarioKey,
      ...storyStart,
      userName: installId ? sql<string | null>`coalesce((
        select ${personas.name} from ${personas}
        where ${personas.userId} = ${chatRooms.userId} and (${personas.id} = ${chatRooms.personaId} or ${personas.isDefault})
        order by (${personas.id} = ${chatRooms.personaId}) desc limit 1
      ), ${roomClassifications.alias})` : sql<null>`null`,
    })
    .from(chatRooms)
    .innerJoin(roomClassifications, eq(roomClassifications.roomId, chatRooms.id))
    .innerJoin(workVersions, and(eq(workVersions.id, before.versionId), eq(workVersions.active, true)))
    .where(and(eq(chatRooms.id, roomId), eq(chatRooms.userId, userId), currentRoomMode(userId)));
  const [after] = await rooms(db, userId, roomId, installId);
  if (!after || before.versionId !== after.versionId || before.seq !== after.seq) return null;
  const result = project(after);
  if (!result.position && after.positionVersion && allowed.length) {
    const last = allowed[allowed.length - 1];
    result.position = { messageId: last.id, offset: 0, seq: after.seq };
  }
  const scene = book && selectedScene(book.scenes, book.sceneKey);
  const statusWindow = mobileStatus(book?.settings, allowed, regenerateId, scene);
  const opening = installId && book && approvedOpening(scene, result.title, book.userName ?? roomReaderWord(book), book.cast ?? []);
  const commands = publicCommands(mobileCommands(book?.settings)).map((item, i) => ({ ...item, id: "command" + i }));
  const pictures = installId && book && approvedIllustrations(
    book.imagesEnabled && templateShowsImages(book.template) ? await attachArt(db, before.versionId, before.creatorId, book.images ?? []) : [], book.cast ?? [],
  );
  return {
    ...result,
    ...(statusWindow && { statusWindow }),
    ...(opening && { opening }),
    ...(commands.length && { commands }),
    ...pictures,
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
