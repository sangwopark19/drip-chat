"use server";

import { and, asc, count, desc, eq, gte, lte, sql } from "drizzle-orm";
import { after } from "next/server";
import { VOICE_CHOICES } from "@/lib/voices";
import { personaChoice, personaForStart } from "@/lib/chat/start-persona";
import { checkBadges } from "@/lib/badges";
import { refresh } from "next/cache";
import { redirect } from "next/navigation";
import { cookies } from "next/headers";
import { REFERRAL_COOKIE, REFERRAL_COOKIE_MAX_AGE } from "@/components/store/referral-cookie";
import { publicInviter } from "@/lib/queries/scene-share";
import { isPublicWork } from "@/lib/public-work";
import { nanoid } from "nanoid";
import { z } from "zod";
import { db } from "@/db";
import { characters, chatRooms, messageFeedback, messages, personas, roomMemories, user, userNotes } from "@/db/schema";
import { layoutIndex, selectLayout } from "@/lib/reply-layout";
import { creatorCommands, editedCommandRef, type CommandRef } from "@/lib/chat-commands";
import { fail, ok, type ActionResult } from "@/lib/actions/result";
import { MESSAGE_FEEDBACK_REASONS } from "@/lib/chat/options";
import { atLeast } from "@/lib/club-tiers";
import { chatReturnPath } from "@/lib/chat/start-intent";
import { pickPersonaForPairing } from "@/lib/chat/persona-pick";
import { deletedEvent, recordRoomEvent } from "@/lib/chat/room-events";
import {
  BRANCH_DAILY_LIMIT,
  BUBBLE_COLORS,
  LOREBOOK_MAX_LIMIT,
  MEMORY_CHUNKS_BASE,
  MEMORY_CHUNKS_MAX,
  USER_NOTE_MAX,
} from "@/lib/config";
import { kstDay, type Executor } from "@/lib/points";
import { characterAccess, getCharacter } from "@/lib/queries/characters";
import { getRoomForUser } from "@/lib/queries/chats";
import { getCurrentUser, type CurrentUser } from "@/lib/session";
import { guestEligible, guestPath, guestScenario, sceneStart, trialPath } from "@/lib/guest/scenes";
import { GUEST_COOKIE, guestState, moveOtherTrials } from "@/lib/guest/store";
import { measureTransfer } from "@/lib/analytics/guest-trials";
import { openingUnlocks } from "@/lib/chat/opening-unlocks";
import { audioAfterEdit, audioFiles } from "@/lib/chat/audio-files";
import { chatRoster } from "@/lib/cast-format";
import { resolvePersona } from "@/lib/chat/context";
import { activeStatusWindow } from "@/lib/status-window";
import { queueRoomFiles, queueStorageDeletion } from "@/lib/storage-cleanup";
import { readWork } from "@/lib/access/works";
import { classifyRoom } from "@/lib/access/rooms";
import { canReadWork } from "@/lib/access/blocks";
import { isSuspended } from "@/lib/moderation";

const uuid = z.string().uuid();
const messageId = z.string().regex(/^[\w-]{1,64}$/);

/**
 * 캐릭터와 대화 시작.
 * - 이어서 대화: 같은 시작 설정(시나리오)으로 최근에 대화한 방, 없으면 새 방
 * - newRoom=1: 항상 새 방
 */
export async function startChat(formData: FormData) {
  await openRoom(formData);
}

export async function startWithPersona(characterId: string, scenarioId: string, input: z.input<typeof personaChoice>) {
  const choice = personaChoice.safeParse(input);
  if (!choice.success || !scenarioId) return fail("페르소나 이름과 설정을 다시 확인해 주세요.");
  const formData = new FormData();
  formData.set("characterId", characterId);
  formData.set("scenarioId", scenarioId);
  formData.set("newRoom", "1");
  return openRoom(formData, choice.data);
}

/** 로그인 전에 체크한 초대도 공개 원작과 양방향 차단을 다시 확인한다. 등록은 방에서 별도로 선택한다. */
async function keepInvite(inviteWork: string, viewer: CurrentUser | null) {
  const inviter = await publicInviter(inviteWork, viewer);
  if (inviter) (await cookies()).set(REFERRAL_COOKIE, inviter.code, {
    maxAge: REFERRAL_COOKIE_MAX_AGE, sameSite: "lax", path: "/", secure: process.env.BETTER_AUTH_URL?.startsWith("https:"),
  });
}

/** 전체 이용가 공개 작품이면 이 브라우저의 체험 상태를 읽는다. 고른 장면을 체험으로 열 수 없으면 null */
async function trialFor(characterId: string, scenarioId: string) {
  const character = await getCharacter(characterId);
  if (!character || !guestEligible(character) || !guestScenario(character, scenarioId)) return null;
  return guestState((await cookies()).get(GUEST_COOKIE)?.value, characterId);
}

async function openRoom(formData: FormData, choice?: z.infer<typeof personaChoice>) {
  const characterId = String(formData.get("characterId") ?? "");
  const scenarioIndex = Number(formData.get("scenarioIndex") ?? 0);
  const scenarioId = String(formData.get("scenarioId") ?? "");
  if (!uuid.safeParse(characterId).success || scenarioId.length > 200) redirect("/");
  const inviteWork = uuid.safeParse(formData.get("inviteWork")).data;
  const newRoom = formData.get("newRoom") === "1";
  const current = await getCurrentUser();
  if (!current) {
    if (choice) return fail("로그인 후 다시 시도해 주세요.");
    const login = formData.get("login") === "1";
    const trial = await trialFor(characterId, scenarioId);
    const talking = trial?.view?.turns.length ? trial.view.id : undefined;
    const open = !login && trial && (talking || trial.left > 0);
    if (inviteWork && (open || talking)) await keepInvite(inviteWork, null);
    // 무료 답변이 남아 있으면 가입 화면 대신 고른 장면의 체험을 연다.
    if (open) redirect(trialPath(characterId, scenarioId));
    const next = talking ? guestPath(talking)
      : await chatReturnPath({ characterId, scenarioId, inviteWork, scenarioIndex: Number.isSafeInteger(scenarioIndex) && scenarioIndex >= 0 ? scenarioIndex : 0 });
    // 처음 온 사람이 대부분이라 가입 탭으로 연다. 기존 회원은 위쪽 전환으로 로그인한다 (components/auth/auth-shell.tsx).
    redirect(`/${login ? "login" : "signup"}?next=${encodeURIComponent(next)}`);
  }
  // 가입 전에 이 장면에서 나눈 대화가 이 브라우저에 있으면 빈 방 대신 그 대화를 저장한 방을 연다.
  const token = (await cookies()).get(GUEST_COOKIE)?.value;
  if (current.role !== "admin" && token && !choice && !newRoom) {
    const { view } = await guestState(token, characterId);
    if (view?.turns.length && sceneStart(view.scene) === scenarioId) redirect(guestPath(view.id));
  }

  const character = await getCharacter(characterId);
  if (!character) redirect("/");
  if (characterAccess(character, current) !== "ok" || isSuspended(current)) redirect(`/character/${character.id}`);
  // 작품 차단과 양방향 사용자 차단은 새 방과 이어쓰기에 함께 적용한다.
  if (!(await canReadWork(db, current.id, character.id))) redirect(`/character/${character.id}`);
  const index = scenarioId ? character.scenarios.findIndex((scene) => scene.id === scenarioId)
    : Number.isInteger(scenarioIndex) && scenarioIndex >= 0 && scenarioIndex < character.scenarios.length ? scenarioIndex : 0;
  if (index < 0 || !character.scenarios.length) redirect(`/character/${character.id}`);
  const unlockedImages = openingUnlocks(character.scenarios[index]?.firstMessage, character.images);
  // BL은 남성, HL·GL은 여성 페르소나로 시작한다. 맞는 항목이 없으면 기본 페르소나나 방별 호칭을 쓴다.
  const automatic = choice ? null : await pickPersonaForPairing(current.id, character.pairing);
  const result = await db.transaction(async (tx) => {
    // 로그인 복귀나 재시도가 겹쳐도 같은 장면의 방을 한 번만 연다.
    const [account] = await tx.select({ role: user.role }).from(user).where(eq(user.id, current.id)).for("update");
    const adminTest = account.role === "admin";
    const rooms = and(eq(chatRooms.adminTest, adminTest), eq(chatRooms.userId, current.id), eq(chatRooms.characterId, character.id));
    if (!newRoom) {
      const [existing] = await tx.select({ id: chatRooms.id }).from(chatRooms)
        .where(and(rooms, eq(chatRooms.scenarioIndex, index))).orderBy(desc(chatRooms.lastMessageAt)).limit(1);
      if (existing) return ok({ id: existing.id, checkBadge: false });
    }
    const selected = choice ? await personaForStart(tx, current.id, choice) : null;
    if (selected && !selected.ok) return selected;
    const personaId = selected?.data.id ?? automatic?.personaId ?? null;
    const [{ value: roomCount }] = await tx.select({ value: count() }).from(chatRooms).where(rooms);
    const [room] = await tx.insert(chatRooms).values({
      adminTest, userId: current.id, characterId: character.id, scenarioIndex: index,
      title: roomCount > 0 ? `${character.name} #${roomCount + 1}` : "",
      modelId: character.recommendedModel, personaId,
      ...(unlockedImages.length ? { unlockedImages } : {}),
    }).returning({ id: chatRooms.id });
    if (!character.isAdult) {
      const approved = await readWork(tx, current.id, character.id);
      const key = character.scenarios[index]?.id;
      if (approved) await classifyRoom(tx, room.id, false, approved.scenes.some(scene => scene.key === key) ? key : undefined);
    }
    return ok({ id: room.id, checkBadge: selected?.data.checkBadge ?? false });
  });
  if (!result.ok) return result;
  if (result.data.checkBadge) after(() => checkBadges(current.id, "persona"));
  if (current.role !== "admin" && inviteWork && isPublicWork(character)) await keepInvite(inviteWork, current);
  // 가입 전에 이 브라우저에서 나눈 무료 대화는 가입·로그인을 마치고 돌아온 이 시점에 함께 저장한다.
  if (token && formData.get("trials") === "1") {
    const trials = await moveOtherTrials(current.id, { token }).catch(() => (console.warn("[guest] 다른 작품 체험 이관 실패"), []));
    if (formData.get("measure") === "1") for (const moved of trials) {
      await measureTransfer(moved.id, moved.roomId, current.id).catch(() => console.warn("[ads] 체험 이관 집계 실패"));
    }
  }
  redirect(`/chat/${result.data.id}`);
}

async function ownedRoom(roomId: string) {
  const current = await getCurrentUser();
  if (!current) return { error: "로그인이 필요합니다" } as const;
  if (!uuid.safeParse(roomId).success) return { error: "잘못된 요청입니다" } as const;
  const room = await getRoomForUser(roomId, current.id);
  if (!room) return { error: "대화방을 찾을 수 없습니다" } as const;
  return { room, current } as const;
}

const recount = (ex: Executor, roomId: string) =>
  ex
    .update(chatRooms)
    .set({ messageCount: sql`(select count(*)::int from ${messages} where ${messages.roomId} = ${roomId})` })
    .where(eq(chatRooms.id, roomId));

const bubbleValues = BUBBLE_COLORS.map((b) => b.value) as [string, ...string[]];

const settingsSchema = z.object({
  title: z.string().trim().max(40).optional(),
  userNote: z.string().max(USER_NOTE_MAX).optional(),
  personaId: uuid.nullable().optional(),
  userNoteId: uuid.nullable().optional(),
  modelId: z.string().max(100).nullable().optional(),
  storyMode: z.boolean().optional(),
  impersonation: z.boolean().optional(),
  imagesEnabled: z.boolean().optional(),
  multiImage: z.boolean().optional(),
  statusTop: z.boolean().optional(),
  voice: z.enum(VOICE_CHOICES).optional(),
  autoImage: z.boolean().optional(),
  inlineImages: z.boolean().optional(),
  bubble: z.enum(bubbleValues).optional(),
  lorebookLimit: z.number().int().min(1).max(LOREBOOK_MAX_LIMIT).optional(),
  memoryBookAuto: z.boolean().optional(),
  memoryChunks: z.number().int().min(MEMORY_CHUNKS_BASE).max(MEMORY_CHUNKS_MAX).optional(),
});

export type RoomSettingsInput = z.input<typeof settingsSchema>;

/** 채팅방 단위 설정 저장 */
export async function updateRoomSettings(roomId: string, input: RoomSettingsInput): Promise<ActionResult> {
  const owned = await ownedRoom(roomId);
  if ("error" in owned) return fail(owned.error!);
  const parsed = settingsSchema.safeParse(input);
  if (!parsed.success) return fail("설정 값을 다시 확인해 주세요");
  const { bubble, multiImage, statusTop, voice, ...data } = parsed.data;
  const userId = owned.current.id;
  if (bubble && BUBBLE_COLORS.find((b) => b.value === bubble)?.club && !atLeast(owned.current.clubTier, "baron")) {
    return fail("아른 클럽 남작 등급부터 쓸 수 있는 말풍선이에요");
  }

  if (data.personaId) {
    const [p] = await db
      .select({ id: personas.id })
      .from(personas)
      .where(and(eq(personas.id, data.personaId), eq(personas.userId, userId)));
    if (!p) return fail("페르소나를 찾을 수 없습니다");
  }
  if (data.userNoteId) {
    const [n] = await db
      .select({ characterId: userNotes.characterId })
      .from(userNotes)
      .where(and(eq(userNotes.id, data.userNoteId), eq(userNotes.userId, userId)));
    if (!n || (n.characterId && n.characterId !== owned.room.characterId)) return fail("유저노트를 찾을 수 없습니다");
  }
  if (data.lorebookLimit !== undefined) {
    const character = await getCharacter(owned.room.characterId);
    const max = Math.min(character?.chatSettings?.lorebookMax ?? LOREBOOK_MAX_LIMIT, LOREBOOK_MAX_LIMIT);
    data.lorebookLimit = Math.max(1, Math.min(data.lorebookLimit, max));
  }
  // 바꾼 키만 DB에서 합쳐 동시에 온 다른 방 설정을 덮어쓰지 않는다.
  const stylePatch = {
    ...(voice ? { voice } : {}),
    ...(statusTop !== undefined ? { statusTop } : {}),
    ...(bubble !== undefined ? { bubble } : {}),
    ...(multiImage !== undefined ? { multiImage } : {}),
  };
  const style = Object.keys(stylePatch).length
    ? sql`coalesce(${chatRooms.style}, '{}'::jsonb) || ${JSON.stringify(stylePatch)}::jsonb`
    : undefined;
  if (!Object.keys(data).length && !style) return ok(undefined);
  await db
    .update(chatRooms)
    .set({ ...data, ...(style ? { style } : {}) })
    .where(eq(chatRooms.id, roomId));
  // 제목·페르소나·노트처럼 서버에서 그리는 값이 바뀌었을 때만 화면을 다시 그린다.
  if (data.title !== undefined || data.personaId !== undefined || data.userNoteId !== undefined || data.userNote !== undefined) refresh();
  return ok(undefined);
}

export async function deleteChatRoom(roomId: string) {
  const owned = await ownedRoom(roomId);
  if ("error" in owned) return fail(owned.error!);
  // 장면 이미지·음성 파일은 정기 작업이 저장소에서 지운다(앨범이나 분기한 방이 쓰면 남긴다).
  await queueRoomFiles(db, owned.current.id, [roomId]);
  await db.delete(chatRooms).where(eq(chatRooms.id, roomId));
  redirect(`/character/${owned.room.characterId}`);
}

/**
 * 메시지 본문을 고친다. 사용자 메시지는 단축어 기록(meta.command)도 고친 글에 맞춘다: 맨 앞 명령이 그대로면 기록을 두고,
 * 명령을 넣거나 바꿨으면 지금 작품 단축어로 다시 푼다. 그래야 다시 생성할 때 화면의 칩과 같은 지시가 들어간다.
 * command: 고친 사용자 메시지의 단축어 기록 (제작자 단축어가 없으면 null, 캐릭터 답변이면 undefined)
 */
export async function editMessage(
  roomId: string,
  id: string,
  content: string,
): Promise<ActionResult<{ command?: CommandRef | null }>> {
  const owned = await ownedRoom(roomId);
  if ("error" in owned) return fail(owned.error!);
  const text = content.trim();
  if (!messageId.safeParse(id).success || !text || text.length > 8000) return fail("잘못된 입력입니다");
  const target = and(eq(messages.id, id), eq(messages.roomId, roomId));
  const [msg] = await db.select().from(messages).where(target);
  if (!msg) return fail("메시지를 찾을 수 없습니다");
  const character = msg.audio ? await getCharacter(owned.room.characterId) : null;
  const reader = character ? (await resolvePersona(owned.room)).name : "";
  const selected = layoutIndex(msg.meta.layouts, msg.variants, msg.content);
  const variants = msg.variants.map((v, i) => (i === selected ? text : v));
  let command: CommandRef | null | undefined;
  let meta = msg.meta;
  if (msg.role === "user") {
    const [character] = await db
      .select({ chatSettings: characters.chatSettings })
      .from(characters)
      .where(eq(characters.id, owned.room.characterId));
    command = editedCommandRef(text, creatorCommands(character?.chatSettings), msg.meta.command) ?? null;
    meta = { ...msg.meta };
    if (command) meta.command = command;
    else delete meta.command;
  }
  return db.transaction(async (tx) => {
    const [latest] = await tx.select().from(messages).where(target).for("update");
    if (!latest || latest.content !== msg.content || JSON.stringify(latest.variants) !== JSON.stringify(msg.variants)
      || JSON.stringify(latest.meta) !== JSON.stringify(msg.meta) || (!msg.audio && latest.audio)) {
      return fail("다른 화면에서 답변이 바뀌었어요. 새로고침 후 다시 수정해 주세요.");
    }
    if (latest.ttsJob && latest.ttsJob.until > Date.now()) {
      return fail("음성을 만드는 중이에요. 완성된 뒤에 수정해 주세요.");
    }
    const files = latest.audio && character && latest.content !== text
      ? audioAfterEdit(latest.audio, variants.length ? variants : [text], chatRoster(character.cast, character.name, reader),
        Boolean(activeStatusWindow(character.chatSettings?.statusWindow)))
      : null;
    if (files) await queueStorageDeletion(tx, files.dropped);
    await tx.update(messages).set({
      content: text, variants, meta, ...(files && { audio: files.audio }), editedAt: new Date(),
    }).where(target);
    await recordRoomEvent(tx, roomId, { type: "message_edit", messageId: id });
    return ok({ command });
  });
}

/** 메시지 하나만 지운다. 이후 대화는 그대로 두고, 차감한 드립은 돌려주지 않는다. 장면 이미지는 앨범에 남는다. */
export async function deleteMessage(roomId: string, id: string): Promise<ActionResult> {
  const owned = await ownedRoom(roomId);
  if ("error" in owned) return fail(owned.error!);
  if (!messageId.safeParse(id).success) return fail("잘못된 요청입니다");
  const removed = await db.transaction(async (tx) => {
    const rows = await tx
      .delete(messages)
      .where(and(eq(messages.id, id), eq(messages.roomId, roomId)))
      .returning({ id: messages.id, audio: messages.audio });
    await queueStorageDeletion(tx, rows.flatMap(r => audioFiles(r.audio).map(file => file.url)));
    if (!rows.length) return false;
    await recount(tx, roomId);
    await recordRoomEvent(tx, roomId, deletedEvent([id]));
    return true;
  });
  if (!removed) return fail("메시지를 찾을 수 없습니다");
  return ok(undefined);
}

/** 해당 메시지부터 이후 대화를 모두 지운다 (되감기). 그 구간만 요약한 세부기억 조각도 함께 지운다. */
export async function deleteMessagesFrom(roomId: string, id: string): Promise<ActionResult> {
  const owned = await ownedRoom(roomId);
  if ("error" in owned) return fail(owned.error!);
  if (!messageId.safeParse(id).success) return fail("잘못된 요청입니다");
  const [msg] = await db.select().from(messages).where(and(eq(messages.id, id), eq(messages.roomId, roomId)));
  if (!msg) return fail("메시지를 찾을 수 없습니다");
  await db.transaction(async (tx) => {
    const removed = await tx
      .delete(messages)
      .where(and(eq(messages.roomId, roomId), gte(messages.createdAt, msg.createdAt)))
      .returning({ id: messages.id, audio: messages.audio });
    await queueStorageDeletion(tx, removed.flatMap(r => audioFiles(r.audio).map(file => file.url)));
    await tx.delete(roomMemories).where(and(eq(roomMemories.roomId, roomId), gte(roomMemories.startAt, msg.createdAt)));
    await recount(tx, roomId);
    await recordRoomEvent(tx, roomId, deletedEvent(removed.map((r) => r.id)));
  });
  return ok(undefined);
}

/** 채팅 초기화: 방은 두고 메시지를 모두 지운다. clearMemory면 메모리북·세부기억도 비운다. */
export async function resetChat(roomId: string, clearMemory: boolean): Promise<ActionResult> {
  const owned = await ownedRoom(roomId);
  if ("error" in owned) return fail(owned.error!);
  await db.transaction(async (tx) => {
    const removed = await tx.delete(messages).where(eq(messages.roomId, roomId)).returning({ audio: messages.audio });
    await queueStorageDeletion(tx, removed.flatMap(r => audioFiles(r.audio).map(file => file.url)));
    if (clearMemory) await tx.delete(roomMemories).where(eq(roomMemories.roomId, roomId));
    await tx
      .update(chatRooms)
      .set({ messageCount: 0, ...(clearMemory ? { memoryBook: "", memoryBookUntil: null } : {}) })
      .where(eq(chatRooms.id, roomId));
    await recordRoomEvent(tx, roomId, { type: "messages_reset" });
  });
  refresh();
  return ok(undefined);
}

/** 재생성 후보 중 하나를 현재 답변으로 고른다. */
export async function selectVariant(roomId: string, id: string, index: number): Promise<ActionResult<{ content: string }>> {
  const owned = await ownedRoom(roomId);
  if ("error" in owned) return fail(owned.error!);
  if (!Number.isInteger(index)) return fail("잘못된 요청입니다");
  return db.transaction(async (tx) => {
    const target = and(eq(messages.id, id), eq(messages.roomId, roomId));
    const [msg] = await tx.select().from(messages).where(target).for("update");
    if (!msg || msg.role !== "assistant") return fail("메시지를 찾을 수 없습니다");
    const content = msg.variants[index];
    if (content === undefined) return fail("잘못된 요청입니다");
    await tx.update(messages).set({ content, meta: { ...msg.meta, layouts: selectLayout(msg.meta.layouts, msg.variants.length, index) } }).where(target);
    await recordRoomEvent(tx, roomId, { type: "variant_switch", messageId: id });
    return ok({ content });
  });
}

/**
 * 이 메시지까지의 대화를 복사해 새 대화방을 만든다.
 * 페르소나·유저노트·메모리북·방 설정·해금 이미지·분기 시점 이전의 세부기억 조각을 함께 복사한다.
 */
export async function branchRoom(roomId: string, id: string, title?: string): Promise<ActionResult<{ roomId: string }>> {
  const owned = await ownedRoom(roomId);
  if ("error" in owned) return fail(owned.error!);
  if (!messageId.safeParse(id).success) return fail("잘못된 요청입니다");
  const name = (title ?? "").trim().slice(0, 40);
  const source = owned.room;

  const start = new Date(`${kstDay()}T00:00:00+09:00`);
  const [{ value: today }] = await db
    .select({ value: count() })
    .from(chatRooms)
    .where(and(eq(chatRooms.userId, owned.current.id), sql`${chatRooms.branchedFrom} is not null`, gte(chatRooms.createdAt, start)));
  if (today >= BRANCH_DAILY_LIMIT) return fail(`분기는 하루 ${BRANCH_DAILY_LIMIT}번까지 할 수 있어요. 내일 다시 시도해 주세요.`);

  const all = await db.select().from(messages).where(eq(messages.roomId, roomId)).orderBy(asc(messages.createdAt), asc(messages.id));
  const cut = all.findIndex((m) => m.id === id);
  if (cut < 0) return fail("메시지를 찾을 수 없습니다");
  const copied = all.slice(0, cut + 1);
  if (!copied.some((m) => m.role === "user")) return fail("내가 보낸 메시지가 있어야 분기할 수 있어요");
  const cutAt = copied[copied.length - 1].createdAt;

  const newRoomId = await db.transaction(async (tx) => {
    const [room] = await tx
      .insert(chatRooms)
      .values({
        adminTest: source.adminTest,
        userId: source.userId,
        characterId: source.characterId,
        scenarioIndex: source.scenarioIndex,
        personaId: source.personaId,
        userNote: source.userNote,
        userNoteId: source.userNoteId,
        modelId: source.modelId,
        memoryBook: source.memoryBook,
        memoryBookAuto: source.memoryBookAuto,
        // 메모리북이 분기 시점 이후까지 요약했다면 분기 시점부터 다시 이어서 요약한다.
        memoryBookUntil: source.memoryBookUntil && source.memoryBookUntil > cutAt ? cutAt : source.memoryBookUntil,
        detailedMemory: source.detailedMemory,
        memoryChunks: source.memoryChunks,
        storyMode: source.storyMode,
        style: source.style,
        impersonation: source.impersonation,
        imagesEnabled: source.imagesEnabled,
        autoImage: source.autoImage,
        inlineImages: source.inlineImages,
        lorebookLimit: source.lorebookLimit,
        unlockedImages: source.unlockedImages,
        adScene: source.adScene,
        branchedFrom: source.id,
        title: name || `${source.title || "대화"} (분기)`.slice(0, 40),
        messageCount: copied.length,
      })
      .returning({ id: chatRooms.id });
    await tx.insert(messages).values(
      copied.map((m) => ({
        id: `m_${nanoid(18)}`,
        roomId: room.id,
        role: m.role,
        content: m.content,
        variants: m.variants,
        meta: m.meta,
        attachments: m.attachments,
        audio: m.audio,
        // 복사본은 사용량 집계(무료 한도·수익 정산)에서 빠지도록 과금 정보를 비운다.
        modelId: null,
        cost: 0,
        paidCost: 0,
        // 원래 시각을 유지해 세부기억 조각의 구간과 맞춘다.
        createdAt: m.createdAt,
      })),
    );
    const memories = await tx
      .select()
      .from(roomMemories)
      .where(and(eq(roomMemories.roomId, source.id), lte(roomMemories.endAt, cutAt)));
    if (memories.length) {
      await tx.insert(roomMemories).values(
        memories.map((m) => ({ roomId: room.id, content: m.content, startAt: m.startAt, endAt: m.endAt, embedding: m.embedding })),
      );
    }
    return room.id;
  });
  return ok({ roomId: newRoomId });
}

const feedbackSchema = z.object({
  rating: z.enum(["like", "dislike"]).nullable(),
  reason: z.enum(MESSAGE_FEEDBACK_REASONS.map((r) => r.value) as [string, ...string[]]).optional(),
  detail: z.string().trim().max(300).optional(),
});

/** 답변 평가: 좋아요 / 아쉬워요(사유). rating=null이면 평가를 지운다. */
export async function rateMessage(roomId: string, id: string, input: z.input<typeof feedbackSchema>): Promise<ActionResult> {
  const owned = await ownedRoom(roomId);
  if ("error" in owned) return fail(owned.error!);
  const parsed = feedbackSchema.safeParse(input);
  if (!parsed.success || !messageId.safeParse(id).success) return fail("잘못된 입력입니다");
  const [msg] = await db
    .select({ role: messages.role, modelId: messages.modelId })
    .from(messages)
    .where(and(eq(messages.id, id), eq(messages.roomId, roomId)));
  if (!msg || msg.role !== "assistant") return fail("메시지를 찾을 수 없습니다");
  const { rating, reason, detail } = parsed.data;
  if (!rating) {
    await db.delete(messageFeedback).where(and(eq(messageFeedback.messageId, id), eq(messageFeedback.userId, owned.current.id)));
    return ok(undefined);
  }
  const values = {
    rating,
    reason: rating === "dislike" ? (reason ?? "other") : "",
    detail: rating === "dislike" ? (detail ?? "") : "",
    modelId: msg.modelId,
  };
  await db
    .insert(messageFeedback)
    .values({ messageId: id, userId: owned.current.id, ...values })
    .onConflictDoUpdate({ target: messageFeedback.messageId, set: { ...values, createdAt: new Date() } });
  return ok(undefined);
}
