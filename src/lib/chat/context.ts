import "server-only";
import { roomScenario } from "@/lib/guest/scenes";
import { and, count, desc, eq, gte, isNotNull, sql } from "drizzle-orm";
import { db } from "@/db";
import { chatRooms, messages, personas, roomClassifications, userNotes, type ChatRoom } from "@/db/schema";
import type { AdultContentLevel } from "@/lib/adult-content";
import {
  applyShortcut,
  buildSystemPrompt,
  buildTurnContext,
  mainSpeakerName,
  memoryBookPlacement,
  scenarioOpening,
  type PromptTurn,
} from "@/lib/ai/prompt";
import { creatorCommands } from "@/lib/chat-commands";
import { fillPlaceholders } from "@/lib/chat-format";
import { contextWindow } from "@/lib/chat/context-window";
import { retrieveMemories } from "@/lib/chat/memory";
import { CONTINUE_STORY_TURN, memoryQuery } from "@/lib/chat/memory-text";
import { roomLorebookLimit, selectTurnSettings } from "@/lib/chat/turn-selection";
import { storyStart } from "@/lib/chat/story-start";
import { ROOM_MESSAGES_LIMIT, type OutputLanguage } from "@/lib/config";
import { kstDay } from "@/lib/points";
import { roomReaderWord, SELF_WORD } from "@/lib/reader-word";
import type { CharacterWithMeta } from "@/lib/queries/characters";
import {
  activeStatusWindow, readStatusWindow, statusWindowTag, stripStatusWindow, withStatusWindowOpening,
  type ActiveStatusWindow, type StatusWindowConfig,
} from "@/lib/status-window";
import { templateShowsImages } from "@/lib/system-template";
import { loadLinkedWorld } from "@/lib/worlds/linked";

const GENDER_LABEL: Record<string, string> = { female: "여성", male: "남성" };

/** 성별·나이를 설명 앞에 붙여 캐릭터가 함께 인식하게 한다. */
function describe(p: { description: string; gender?: string; age?: string }) {
  const facts = [
    GENDER_LABEL[p.gender ?? ""] ? `성별: ${GENDER_LABEL[p.gender ?? ""]}` : "",
    p.age?.trim() ? `나이: ${p.age.trim()}` : "",
  ].filter(Boolean);
  return [facts.join(", "), p.description.trim()].filter(Boolean).join("\n");
}

export type ResolvedPersona = {
  name: string;
  description: string;
  /** male · female · ""(정하지 않음). 정하면 프롬프트가 그 성별로만 부르고 묘사하게 한다 */
  gender: string;
  /** persona: 방에 고른 페르소나, default: 기본 페르소나, alias: 방 호칭 (정하지 않았으면 '당신', 예전 이야기는 '나') */
  source: "persona" | "default" | "alias";
};

/** 방에 연결된 페르소나 → 기본 페르소나 → 방별 호칭 → 독자를 부르는 말(lib/reader-word.ts) 순으로 사용자 정체성을 정한다. */
export async function resolvePersona(room: Pick<ChatRoom, "personaId" | "userId" | "id">): Promise<ResolvedPersona> {
  if (room.personaId) {
    const [p] = await db
      .select()
      .from(personas)
      .where(and(eq(personas.id, room.personaId), eq(personas.userId, room.userId)));
    if (p) return { name: p.name, description: describe(p), gender: p.gender, source: "persona" };
  }
  const [def] = await db
    .select()
    .from(personas)
    .where(and(eq(personas.userId, room.userId), eq(personas.isDefault, true)));
  if (def) return { name: def.name, description: describe(def), gender: def.gender, source: "default" };
  const [story] = await db.select({ alias: roomClassifications.alias, ...storyStart }).from(chatRooms)
    .leftJoin(roomClassifications, eq(roomClassifications.roomId, chatRooms.id))
    .where(and(eq(chatRooms.id, room.id), eq(chatRooms.userId, room.userId)));
  return { name: story?.alias?.trim() || (story ? roomReaderWord(story) : SELF_WORD), description: "", gender: "", source: "alias" };
}

/** 방에 적용할 유저노트: 라이브러리에서 고른 노트 → 방 전용 메모 순 */
export async function resolveUserNote(room: Pick<ChatRoom, "userNoteId" | "userNote" | "userId">) {
  if (room.userNoteId) {
    const [note] = await db
      .select()
      .from(userNotes)
      .where(and(eq(userNotes.id, room.userNoteId), eq(userNotes.userId, room.userId)));
    if (note) return { content: note.content, extended: note.extended, title: note.title };
  }
  return { content: room.userNote, extended: false, title: "" };
}

/** 무료 모델로 오늘(KST) 받은 응답 수 */
export async function freeRepliesToday(userId: string) {
  const start = new Date(`${kstDay()}T00:00:00+09:00`);
  const [row] = await db
    .select({ value: count() })
    .from(messages)
    .innerJoin(chatRooms, eq(chatRooms.id, messages.roomId))
    .where(
      and(
        eq(chatRooms.userId, userId),
        eq(messages.role, "assistant"),
        eq(messages.cost, 0),
        isNotNull(messages.modelId),
        gte(messages.createdAt, start),
      ),
    );
  return row?.value ?? 0;
}

type BuildOptions = {
  /** 요금 계산 때 읽은 노트가 있으면 같은 내용·확장 여부를 그대로 쓴다. */
  note?: Awaited<ReturnType<typeof resolveUserNote>>;
  room: ChatRoom;
  character: CharacterWithMeta;
  persona: { name: string; description: string; gender?: string };
  /** 재생성 대상처럼 기록에서 뺄 메시지 */
  excludeMessageId?: string;
  memoryLimit: number;
  /** 목표 본문 글자 수 (replyTargetChars). 보조 작업(추천 답장)은 넘기지 않아 분량 지시를 넣지 않는다 */
  replyChars?: number;
  shortReply?: boolean;
  /** 성인 대화의 수위 (adultContentLevelFor). 성인 대화가 아니면 null */
  adultLevel: AdultContentLevel | null;
  language?: OutputLanguage;
  /** 세부기억 조각을 몇 개 불러올지 (0이면 끔) */
  memoryChunks?: number;
  /** 사용자 입력 없이 이야기를 이어서 쓰게 한다 */
  continueStory?: boolean;
  /** 재생성할 때 사용자가 적은 원하는 방향 */
  direction?: string;
  /** 입력창 이미지 토글: 이번 답변이 장면 이미지로 그려진다 */
  imageRequested?: boolean;
  /** 사진을 보여 주는 장면에 status photo 속성을 쓰게 한다 (기본: 방의 채팅 이미지 설정) */
  photos?: boolean;
  /** 성인 장면 모드: 답변 중 이미지 자리(<image scene/>)를 고르게 한다 */
  inlineImages?: boolean;
  /** 고정 상태창 (캐릭터 chatSettings.statusWindow). 채팅 답변에만 넘긴다. 보조 작업(추천 답장)은 넘기지 않아 태그 지시를 넣지 않는다 */
  statusWindow?: StatusWindowConfig | null;
};

/**
 * 모델에 보낼 첫 게임 답변의 빠진 값만 이전 답변에서 복원한다. 과거 본문은 보내지 않는다.
 * 대개 첫 답변 하나로 충분하며, 문맥 계산용으로 이미 읽어 둔 행도 부족할 때만 더 읽는다.
 * 답변 수정·후보 선택으로 바뀔 수 있는 값은 화면처럼 현재 갈래의 content에서 읽는다.
 */
async function carryGameState(
  roomId: string,
  window: ActiveStatusWindow,
  turns: PromptTurn[],
  previous: { role: string; content: string }[],
  loaded: number,
  total: number,
) {
  const first = turns.find(t => t.role === "assistant");
  const values = readStatusWindow(first?.content ?? "", window) ?? {};
  const missing = new Set(window.fields.map(f => f.id).filter(id => !Object.hasOwn(values, id)));
  if (!missing.size) return;

  function absorb(reply: string) {
    const state = readStatusWindow(reply, window);
    if (!state) return;
    for (const id of missing) {
      if (!Object.hasOwn(state, id)) continue;
      values[id] = state[id];
      missing.delete(id);
    }
  }
  for (let i = previous.length - 1; i >= 0 && missing.size; i--) {
    if (previous[i].role === "assistant") absorb(previous[i].content);
  }
  // 화면에 불러오는 최근 메시지 범위에서만, 사용자 메시지도 개수에 포함해 역순으로 센다.
  const end = Math.min(total, ROOM_MESSAGES_LIMIT);
  for (let offset = loaded, batch = 24; missing.size && offset < end; batch *= 4) {
    const rows = await db.select({
      reply: sql<string | null>`case when ${messages.role} = 'assistant' then ${messages.content} end`,
    }).from(messages).where(eq(messages.roomId, roomId))
      .orderBy(desc(messages.createdAt), desc(messages.id))
      .offset(offset).limit(Math.min(batch, end - offset));
    if (!rows.length) break;
    for (const { reply } of rows) {
      if (reply) absorb(reply);
      if (!missing.size) break;
    }
    offset += rows.length;
  }
  const tag = statusWindowTag(window, values);
  if (!tag) return;
  if (first) first.content = `${stripStatusWindow(first.content).text.trimEnd()}\n${tag}`;
  else turns.unshift({ role: "assistant", content: tag });
}

/**
 * 시스템 프롬프트와 모델 입력 메시지를 만든다.
 * system은 대화 중 거의 바뀌지 않는 부분만 담고, 턴마다 바뀌는 로어북·세부기억·특별 지시는 context로 따로 돌려준다.
 * 채팅 라우트는 context를 마지막 사용자 턴 뒤에 붙인다(withFormatReminder, 위치는 모델별 contextPlacement).
 * 그래야 시스템 프롬프트와 대화 기록이 캐시에 남는다.
 */
export async function buildChatContext(opts: BuildOptions) {
  // 기억 범위보다 조금 더(제외할 메시지 몫)만 최신순으로 읽는다. 긴 방에서도 요청 비용이 일정하다.
  const rows = (
    await db
      .select({
        id: messages.id,
        role: messages.role,
        content: messages.content,
        meta: messages.meta,
        createdAt: messages.createdAt,
        // 방 전체 메시지 수 (창 시작점을 정하는 기준). 같은 쿼리의 독립 서브쿼리라 한 번만 세고, 본 쿼리는 최근 행만 읽는다.
        roomTotal: sql<number>`(select count(*) from ${messages} where ${messages.roomId} = ${opts.room.id})`.mapWith(Number),
      })
      .from(messages)
      .where(eq(messages.roomId, opts.room.id))
      .orderBy(desc(messages.createdAt), desc(messages.id))
      .limit(opts.memoryLimit + 2)
  ).reverse();

  const history = rows.filter((r) => r.id !== opts.excludeMessageId);
  const total = (rows[0]?.roomTotal ?? 0) - (rows.length - history.length);
  // 창 시작점을 메시지 수 기준 블록 단위로 정해 다음 블록까지 앞부분이 그대로 유지되게 한다 (프롬프트 캐시 재사용).
  const { start, messages: windowed } = contextWindow(history, total, opts.memoryLimit);
  const scenario = roomScenario(opts.character, opts.room);
  const names = { user: opts.persona.name, char: opts.character.name };
  // 고정 상태창을 켠 작품이면 로어북·세부기억 검색에서 답변 끝 상태창 태그를 뺀다 (태그 지시를 넣지 않는 보조 작업도 같다).
  const statusWindowOn = Boolean(activeStatusWindow(opts.character.chatSettings?.statusWindow));

  // 단축어는 명령을 빼고 마지막 사용자 메시지 것만 이번 답변 지시로 전달한다. 제작자 단축어는 저장된 작품 설정에서만 찾고,
  // 메시지마다 보낼 때 남긴 기록(meta.command)이 있을 때만 푼다(나중에 생긴 같은 이름 단축어로 지난 글을 바꾸지 않는다).
  // 지난 대화에 남은 {{user}}·{{char}}(모델이 그대로 쓴 답변, 예전에 고른 제작자 답변 고르기)도 이름으로 바꿔 보낸다.
  // 없으면 글이 그대로라 프롬프트 캐시는 바뀌지 않는다.
  const shortcut = applyShortcut(
    windowed.map((r) => ({
      role: r.role === "user" ? "user" : "assistant",
      content: fillPlaceholders(r.content, names),
      command: r.meta?.command,
    })),
    creatorCommands(opts.character.chatSettings),
    { recorded: true },
  );
  const turns: PromptTurn[] = shortcut.turns;
  let turnInstruction = shortcut.instruction;
  // 기억 범위 안에 대화 시작점이 들어오면 첫 장면도 함께 보낸다.
  // 프롬프트 확장(custom_plus)은 캐릭터 이미지를 쓰지 않아 첫 장면 감정도 이미지 라벨에서 고르지 않는다.
  // 인물 카드가 있는 작품은 첫 장면의 상태 태그에 시작 장면 등장인물을 넣고 첫 대사에 화자 표시를 붙인다 (소설 모드는 화자 표시를 쓰지 않는다).
  // 고정 상태창을 켠 캐릭터는 첫 장면 끝에 시작 값 태그를 붙여, 모델이 첫 답변부터 그 형식과 값을 이어 간다.
  // 시작 값 출처를 정한 항목은 이 방이 고른 시작 설정의 날짜·시간·장소를 쓴다(화면의 첫 상태창과 같다).
  const opening = withStatusWindowOpening(
    scenarioOpening(scenario, names, templateShowsImages(opts.character.systemTemplate) ? opts.character.images : [], {
      cast: opts.character.cast,
      mainSpeaker: mainSpeakerName(opts.character),
      speakerMarkers: !opts.room.storyMode,
    }),
    opts.statusWindow,
    (t) => fillPlaceholders(t, names),
    scenario,
  );
  if (opening && start === 0) turns.unshift({ role: "assistant", content: opening });

  if (opts.continueStory) {
    turnInstruction = "사용자 입력 없이 지금 장면을 자연스럽게 이어서 전개하라. 직전 답변을 반복하지 않는다.";
    turns.push({ role: "user", content: CONTINUE_STORY_TURN });
  }
  if (opts.direction?.trim()) {
    const direction = `이번 답변은 사용자가 원한 방향으로 다시 쓴다: ${opts.direction.trim()}`;
    turnInstruction = turnInstruction ? `${turnInstruction}\n- ${direction}` : direction;
  }
  // 성인 장면 모드는 답변마다 이미지 자리를 고르므로 사진 지시를 따로 넣지 않는다.
  if (opts.imageRequested && !opts.inlineImages) {
    const image =
      "이번 답변은 장면 이미지로 함께 그려진다. 캐릭터의 모습·표정·옷차림과 장소가 드러나게 묘사하고, 상태 태그에 photo 속성으로 그림에 담길 장면을 한 문장으로 쓴다.";
    turnInstruction = turnInstruction ? `${turnInstruction}\n- ${image}` : image;
  }

  // 세부기억: 문맥 밖(기억 범위 이전) 대화 요약 중 마지막 사용자 메시지와 관련된 조각.
  // 최근 메시지를 이어 붙이면 긴 캐릭터 답변이 질문을 덮어 질문과 상관없는 조각이 온다(memory-text.ts 실측 메모).
  const [memories, note, world] = await Promise.all([
    opts.memoryChunks && opts.memoryChunks > 0 && start > 0
      ? retrieveMemories(opts.room.id, memoryQuery(turns, statusWindowOn), opts.memoryChunks, windowed[0]?.createdAt)
      : [],
    opts.note ?? resolveUserNote(opts.room),
    loadLinkedWorld(opts.character),
  ]);
  // 로어북과 인물 카드는 채팅 테스트와 같은 함수로 고른다. 인물 카드는 로어북 적용 개수에 세지 않는다.
  // 세계관 로어북은 작품 로어북 뒤에 이어 같은 적용 개수 안에서 고른다.
  const settings = selectTurnSettings({
    keywordBooks: opts.character.keywordBooks,
    world,
    cast: opts.character.cast,
    history: turns,
    lorebookLimit: roomLorebookLimit(opts.room.lorebookLimit, opts.character.chatSettings?.lorebookMax),
    prioritizeUserKeywords: opts.character.chatSettings?.prioritizeUserKeywords,
    scenario,
    fromStart: start === 0,
    sceneCast: windowed.findLast((r) => r.role === "assistant")?.meta?.cast,
    mainName: opts.character.name,
    // 상태창을 켠 작품은 캐릭터 답변에서 태그를 뺀 글로 로어북 키워드를 찾는다.
    statusWindow: statusWindowOn,
  });
  const bookPlace = memoryBookPlacement(start);
  const system = buildSystemPrompt({
    character: opts.character,
    world,
    scenario,
    persona: opts.persona,
    userNote: note.content,
    replyChars: opts.replyChars,
    shortReply: opts.shortReply,
    adultLevel: opts.adultLevel,
    // 소설 모드는 방에서 사용자가 고른 값이다 (2026-10-30부터 이전 제작자 고정 값 chatSettings.storyMode는 쓰지 않는다).
    storyMode: opts.room.storyMode,
    language: opts.language,
    memoryBook: bookPlace === "system" ? opts.room.memoryBook : undefined,
    impersonation: opts.room.impersonation,
    photos: opts.photos ?? opts.room.imagesEnabled,
    inlineImages: opts.inlineImages,
    statusWindow: opts.statusWindow,
    castPlacement: settings.castPlacement,
    castCards: settings.systemCards,
  });
  const context = buildTurnContext({
    keywordBooks: settings.keywordBooks,
    names,
    history: turns,
    appliedLore: settings.appliedLore,
    castCards: settings.contextCards,
    memoryBook: bookPlace === "context" ? opts.room.memoryBook : undefined,
    memories: memories.map((m) => m.content),
    turnInstruction,
    userGender: opts.persona.gender,
  });

  if (start > 0 && opts.statusWindow?.gameLimits) {
    const game = activeStatusWindow(opts.statusWindow);
    if (game) {
      await carryGameState(opts.room.id, game, turns, history.slice(0, history.length - windowed.length), rows.length, rows[0]?.roomTotal ?? 0);
    }
  }

  // 일부 모델은 첫 메시지가 user여야 하므로 대화 시작 신호를 넣는다.
  if (turns[0]?.role === "assistant") turns.unshift({ role: "user", content: "(대화를 시작합니다)" });

  return {
    system,
    context,
    turns,
    names,
    note,
    appliedMemoryIds: memories.map((m) => m.id),
    lorebookApplied: settings.lorebookApplied,
    /** 이번 답변에 불러온 인물 카드 이름 (답변 meta.castLoaded). 인물 카드가 없는 작품은 빈 목록 */
    castLoaded: settings.castLoaded,
    lastUserIndex: history.findLastIndex((r) => r.role === "user"),
  };
}
