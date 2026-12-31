import { currentRoomMode } from "@/lib/chat/room-mode";
import "server-only";
import { and, asc, count, desc, eq, gte, inArray, isNotNull, isNull, or, sql } from "drizzle-orm";
import { connection } from "next/server";
import { db } from "@/db";
import { roomClassifications } from "@/db/mobile-access";
import { aiModels, characters, chatRooms, imageGenerations, messageFeedback, messages, personas, userNotes, type StatusWindowConfig } from "@/db/schema";
import { notBlockedRoom, notBlockedWork } from "@/lib/access/blocks";
import { canUseEarlyModel } from "@/lib/club";
import { roomLine } from "@/lib/chat-list";
import { storyStart } from "@/lib/chat/story-start";
import { ROOM_MESSAGES_LIMIT } from "@/lib/config";
import { kstDay } from "@/lib/points";
import { roomReaderWord } from "@/lib/reader-word";
import { canSeeAdult, type CurrentUser } from "@/lib/session";
import { parseFace } from "@/lib/face-frame";
import { characterAccess, coverImageUrl, faceImageFrame, faceImageUrl } from "@/lib/queries/characters";
import { activeStatusWindow } from "@/lib/status-window";

/** 대화 목록의 캐릭터 얼굴: 비공개 에셋을 건너뛴 첫 공개 이미지 (목록 표지가 아니라 대표 이미지) */
const characterImage = faceImageUrl;

/**
 * 사이드바 '최근 대화'. 위반·삭제 캐릭터와 볼 수 없는 성인 캐릭터는 이미지·이름을 가린다.
 * 사이트가 성인 콘텐츠를 숨기는 중이면 성인 캐릭터 대화는 '성인 캐릭터'로도 보이지 않게 아예 뺀다.
 */
export async function getRecentRooms(viewer: CurrentUser, limit = 20) {
  await connection();
  const userId = viewer.id;
  const rows = await db
    .select({
      id: chatRooms.id,
      title: chatRooms.title,
      characterId: characters.id,
      characterName: characters.name,
      characterImage,
      characterFace: faceImageFrame,
      status: characters.status,
      visibility: characters.visibility,
      creatorId: characters.creatorId,
      reviewStatus: characters.reviewStatus,
      moderation: characters.moderation,
      isAdult: characters.isAdult,
      lastMessageAt: chatRooms.lastMessageAt,
      messageCount: chatRooms.messageCount,
    })
    .from(chatRooms)
    .innerJoin(characters, eq(characters.id, chatRooms.characterId))
    .where(and(eq(chatRooms.userId, userId), currentRoomMode(userId), notBlockedWork(userId), !viewer.adultContentVisible ? eq(characters.isAdult, false) : undefined))
    .orderBy(desc(chatRooms.lastMessageAt))
    .limit(limit);
  return rows.map((r) => {
    const access = characterAccess(r, viewer);
    const hidden = access !== "ok" || r.moderation === "violated" || (r.isAdult && !canSeeAdult(viewer));
    const unavailable = access === "deleted" ? "삭제된 캐릭터" : r.isAdult ? "성인 캐릭터" : "이용할 수 없는 작품";
    return {
      id: r.id,
      title: hidden ? null : r.title,
      characterImage: hidden ? null : r.characterImage,
      characterFace: hidden ? undefined : parseFace(r.characterFace),
      characterName: hidden ? unavailable : r.characterName,
    };
  });
}

/**
 * 방의 마지막 메시지를 미리보기로 읽는 데 필요한 컬럼 (chat_rooms ⨝ characters, lib/chat-preview.ts 입력).
 * 메뉴는 대화 내용을 읽지 않고, 홈은 맨 앞 이어보기 방 하나만 읽는다(roomLastLine).
 */
export const roomPreviewColumns = {
  // 마지막 메시지를 누가 썼는지 (내 메시지면 목록에 '나' 표시를 붙이고 대사를 고르지 않는다)
  lastRole: sql<string | null>`(
    select ${messages.role} from ${messages}
    where ${messages.roomId} = ${chatRooms.id}
    order by ${messages.createdAt} desc, ${messages.id} desc limit 1
  )`,
  // 게시글·일기·메신저의 인용문은 최근 대화 카드에서도 캐릭터 대사로 뽑지 않는다.
  lastFormat: sql<string | null>`(
    select ${messages.meta}->'layouts'->'items'->((${messages.meta}->'layouts'->>'selected')::integer)->>'format'
    from ${messages} where ${messages.roomId} = ${chatRooms.id}
    order by ${messages.createdAt} desc, ${messages.id} desc limit 1
  )`,
  lastMessage: sql<string | null>`(
    select ${messages.content} from ${messages}
    where ${messages.roomId} = ${chatRooms.id}
    order by ${messages.createdAt} desc, ${messages.id} desc limit 1
  )`,
  // 마지막 메시지가 제작자 단축어를 쓴 사용자 메시지면 그 이름 (미리보기에서 명령 대신 "(이름)"으로 보인다)
  lastCommandName: sql<string | null>`(
    select ${messages.meta}->'command'->>'name' from ${messages}
    where ${messages.roomId} = ${chatRooms.id}
    order by ${messages.createdAt} desc, ${messages.id} desc limit 1
  )`,
  /**
   * 인물 카드의 이름·별명만 (미리보기에서 화자 표시 @이름@ 을 말풍선과 같은 명단으로 걷어낸다). 카드가 없으면 null.
   * 카드 본문(인물 설정·말투 …)은 읽지 않는다.
   */
  characterSpeakers: sql<{ name: string; aliases: string[] | null }[] | null>`(
    select jsonb_agg(jsonb_build_object('name', c->'name', 'aliases', c->'aliases'))
    from jsonb_array_elements(${characters.cast}) as c
  )`,
  // 고정 상태창 설정 (켠 작품만 미리보기에서 상태창 태그를 뺀다)
  characterStatusWindow: sql<StatusWindowConfig | null>`${characters.chatSettings}->'statusWindow'`,
  /**
   * 미리보기의 {{user}}를 채울 이름: 방에 고른 페르소나 → 기본 페르소나 → 방 호칭 (lib/chat/context.ts resolvePersona와 같은 순서).
   * 모두 없으면 null이고, previewUser가 방 안과 같은 말(lib/reader-word.ts)로 채운다.
   */
  previewUserName: sql<string | null>`coalesce(
    (select ${personas.name} from ${personas}
      where ${personas.id} = ${chatRooms.personaId} and ${personas.userId} = ${chatRooms.userId}),
    (select ${personas.name} from ${personas}
      where ${personas.userId} = ${chatRooms.userId} and ${personas.isDefault} limit 1),
    (select nullif(btrim(${roomClassifications.alias}), '') from ${roomClassifications}
      where ${roomClassifications.roomId} = ${chatRooms.id})
  )`,
  previewAdScene: storyStart.adScene,
  previewRoomAt: storyStart.createdAt,
  previewFirstAt: storyStart.firstMessageAt,
};

type PreviewUser = { previewUserName: string | null; previewAdScene: string | null; previewRoomAt: Date; previewFirstAt: Date | null };
type RoomPreview = PreviewUser & {
  characterName: string; lastMessage: string | null; lastRole: string | null; lastFormat: string | null; lastCommandName: string | null;
  characterSpeakers: { name: string; aliases: string[] | null }[] | null; characterStatusWindow: StatusWindowConfig | null;
};

/** 목록·홈 미리보기에서 독자를 부르는 말. 방 안(resolvePersona)과 같다 */
export function previewUser(r: PreviewUser) {
  return r.previewUserName || roomReaderWord({ adScene: r.previewAdScene, createdAt: r.previewRoomAt, firstMessageAt: r.previewFirstAt });
}

/** 채팅 목록과 홈이 같은 규칙으로 고르는 마지막 한 줄 */
export function previewLine(r: RoomPreview) {
  return roomLine(r.lastMessage, r.lastRole, {
    format: r.lastFormat,
    commandName: r.lastCommandName,
    cast: r.characterSpeakers?.map((m) => ({ name: String(m.name ?? ""), aliases: Array.isArray(m.aliases) ? m.aliases : [] })),
    characterName: r.characterName,
    statusWindow: Boolean(activeStatusWindow(r.characterStatusWindow)),
    names: { user: previewUser(r), char: r.characterName },
  });
}

/** 홈 맨 앞 이어보기에 보여 줄 마지막 한 줄. 볼 수 있는 방인지는 recentResumes가 확인한 뒤 부른다. 19세 작품은 홈에 내용을 띄우지 않는다. */
export async function roomLastLine(viewer: CurrentUser, roomId: string) {
  const [row] = await db
    .select({ characterName: characters.name, ...roomPreviewColumns })
    .from(chatRooms)
    .innerJoin(characters, eq(characters.id, chatRooms.characterId))
    .where(and(eq(chatRooms.id, roomId), eq(chatRooms.userId, viewer.id), currentRoomMode(viewer.id), eq(characters.isAdult, false)));
  return row ? previewLine(row) : null;
}

/** 채팅 목록: 방마다 작품 표지, 마지막 메시지 미리보기, 캐릭터 상태 포함 */
export async function listRooms(userId: string) {
  await connection();
  return db
    .select({
      id: chatRooms.id,
      resumeHint: chatRooms.resumeHint,
      scenarioTitle: sql<string | null>`${characters.scenarios} -> ${chatRooms.scenarioIndex} ->> 'title'`,
      title: chatRooms.title,
      characterId: characters.id,
      characterName: characters.name,
      characterImage: coverImageUrl,
      characterStatus: characters.status,
      characterModeration: characters.moderation,
      characterVisibility: characters.visibility,
      characterIsAdult: characters.isAdult,
      characterCreatorId: characters.creatorId,
      characterReviewStatus: characters.reviewStatus,
      ...roomPreviewColumns,
      lastMessageAt: chatRooms.lastMessageAt,
      messageCount: chatRooms.messageCount,
    })
    .from(chatRooms)
    .innerJoin(characters, eq(characters.id, chatRooms.characterId))
    .where(and(eq(chatRooms.userId, userId), currentRoomMode(userId), notBlockedWork(userId)))
    .orderBy(desc(chatRooms.lastMessageAt));
}

/** 채팅 화면 모델 목록: 배지·할인 전 가격 포함 */
/** 대화방 모델 목록. 아른 클럽 선공개 기간인 모델은 그 등급 이상에게만 보인다(lib/club.ts canUseEarlyModel) */
export async function listChatModels(clubTier = "knight") {
  await connection();
  return db
    .select({
      id: aiModels.id,
      name: aiModels.name,
      description: aiModels.description,
      tier: aiModels.tier,
      cost: aiModels.cost,
      supportsReasoning: aiModels.supportsReasoning,
      isDefault: aiModels.isDefault,
      badge: aiModels.badge,
      listCost: aiModels.listCost,
      earlyTier: aiModels.earlyTier,
      earlyUntil: aiModels.earlyUntil,
    })
    .from(aiModels)
    .where(eq(aiModels.enabled, true))
    .orderBy(asc(aiModels.sortOrder), asc(aiModels.name))
    .then((rows) => rows.filter((m) => canUseEarlyModel(m, clubTier)));
}

export type ChatModel = Awaited<ReturnType<typeof listChatModels>>[number];

/** 방의 답변 평가 (메시지 ID → like | dislike) */
export async function getRoomFeedback(roomId: string, userId: string) {
  await connection();
  const rows = await db
    .select({ messageId: messageFeedback.messageId, rating: messageFeedback.rating, reason: messageFeedback.reason })
    .from(messageFeedback)
    .innerJoin(messages, eq(messages.id, messageFeedback.messageId))
    .where(and(eq(messages.roomId, roomId), eq(messageFeedback.userId, userId)));
  return Object.fromEntries(rows.map((r) => [r.messageId, r.rating === "like" ? "like" : "dislike"])) as Record<string, "like" | "dislike">;
}

/** 유저노트 라이브러리: 이 캐릭터 전용 + 공용 노트 */
export async function listUserNotes(userId: string, characterId: string) {
  await connection();
  return db
    .select()
    .from(userNotes)
    .where(and(eq(userNotes.userId, userId), or(eq(userNotes.characterId, characterId), isNull(userNotes.characterId))))
    .orderBy(desc(userNotes.updatedAt));
}

/** 이 방의 맞춤(장면) 이미지: 방에서 만든 이미지 + 분기로 복사된 메시지에 붙은 이미지 */
export async function listRoomImages(roomId: string, userId: string) {
  await connection();
  const attached = await db
    .select({ attachments: messages.attachments })
    .from(messages)
    .where(and(eq(messages.roomId, roomId), sql`jsonb_array_length(${messages.attachments}) > 0`));
  const attachedIds = attached.flatMap((r) => r.attachments.map((a) => a.generationId)).filter((id) => /^[0-9a-f-]{36}$/i.test(id));
  return db
    .select({
      id: imageGenerations.id,
      url: imageGenerations.url,
      prompt: imageGenerations.prompt,
      messageId: imageGenerations.messageId,
      rating: imageGenerations.rating,
      feedback: imageGenerations.feedback,
      createdAt: imageGenerations.createdAt,
    })
    .from(imageGenerations)
    .where(
      and(
        eq(imageGenerations.userId, userId),
        attachedIds.length ? or(eq(imageGenerations.roomId, roomId), inArray(imageGenerations.id, attachedIds)) : eq(imageGenerations.roomId, roomId),
      ),
    )
    .orderBy(desc(imageGenerations.createdAt))
    .limit(200);
}

/** 오늘(KST) 분기로 만든 방 수 */
export async function branchesToday(userId: string) {
  await connection();
  const start = new Date(`${kstDay()}T00:00:00+09:00`);
  const [row] = await db
    .select({ value: count() })
    .from(chatRooms)
    .where(and(eq(chatRooms.userId, userId), currentRoomMode(userId), isNotNull(chatRooms.branchedFrom), gte(chatRooms.createdAt, start)));
  return row?.value ?? 0;
}

export async function getRoomForUser(roomId: string, userId: string) {
  await connection();
  if (!/^[0-9a-f-]{36}$/i.test(roomId)) return null;
  const [room] = await db
    .select()
    .from(chatRooms)
    .where(and(eq(chatRooms.id, roomId), eq(chatRooms.userId, userId), currentRoomMode(userId), notBlockedRoom(userId)));
  return room ?? null;
}

/** 이 회원이 어느 대화방에서든 메시지를 보낸 적이 있는지 (광고 전환 '첫 대화' 판정) */
export async function hasSentMessage(userId: string) {
  await connection();
  const [row] = await db
    .select({ id: messages.id })
    .from(messages)
    .innerJoin(chatRooms, eq(chatRooms.id, messages.roomId))
    .where(and(eq(chatRooms.userId, userId), currentRoomMode(userId), eq(messages.role, "user")))
    .limit(1);
  return Boolean(row);
}

/** 최근 ROOM_MESSAGES_LIMIT개 메시지를 시간순으로 */
export async function getRoomMessages(roomId: string, limit = ROOM_MESSAGES_LIMIT) {
  await connection();
  const rows = await db
    .select()
    .from(messages)
    .where(eq(messages.roomId, roomId))
    .orderBy(desc(messages.createdAt), desc(messages.id))
    .limit(limit);
  return rows.reverse();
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
    .where(and(eq(chatRooms.userId, userId), currentRoomMode(userId), eq(chatRooms.characterId, characterId), notBlockedRoom(userId)))
    .orderBy(desc(chatRooms.lastMessageAt));
}

export async function listPersonas(userId: string) {
  await connection();
  return db.select().from(personas).where(eq(personas.userId, userId)).orderBy(desc(personas.isDefault), asc(personas.createdAt));
}
