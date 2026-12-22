import "server-only";
import { mobileConsentScope } from "@/lib/mobile/ai-policy";
import { approveMemory, projectedText, readRoom } from "@/lib/access/rooms";
import { mobileGate } from "@/lib/mobile/auth/consent";
import { lockFamily, type Principal } from "@/lib/mobile/auth/session";
import { classify } from "@/lib/mobile/safety";
import type { Executor } from "@/lib/points";
import { trialMemoryConsent } from "@/lib/mobile/auth/trial";
import { and, asc, count, desc, eq, gt, gte, inArray, lte, sql } from "drizzle-orm";
import { embed, embedMany } from "ai";
import { db } from "@/db";
import {
  characters,
  consentHeads,
  chatRooms,
  messages,
  roomMemories,
  type CastMember,
  type ChatRoom,
  type MessageMeta,
  type RoomMemory,
  type StatusWindowConfig,
} from "@/db/schema";
import { embeddingModel, embeddingModelId, isMockMode, utilityModel } from "@/lib/ai/provider";
import { failureNote, generateTextWithUsage, recordUsage, type UsageScope } from "@/lib/ai/usage";
import { castNamedText } from "@/lib/cast-format";
import { withoutCommand } from "@/lib/chat-commands";
import {
  MEMORY_BOOK_INTERVAL,
  MEMORY_BOOK_MAX,
  MEMORY_CHUNK_MAX_CHARS,
  MEMORY_CHUNK_MESSAGES,
} from "@/lib/config";
import { withJosa } from "@/lib/josa";
import { activeStatusWindow, withoutStatusWindow } from "@/lib/status-window";
import {
  MEMORY_SUMMARY_INSTRUCTIONS,
  clipToChars,
  dropUnfinishedLine,
  fitMemoryBook,
  memoryBookInstruction,
  summaryMaxTokens,
  summaryTargetChars,
} from "@/lib/chat/memory-text";

/*
 * 장기 기억.
 * - 메모리북: 대화가 MEMORY_BOOK_INTERVAL개 쌓일 때마다 합의·제약, 고정 사실, 줄거리로 다시 요약한다.
 * - 세부기억: MEMORY_CHUNK_MESSAGES개 단위로 대화 구간을 요약한 조각을 만들고,
 *   답변할 때 마지막 사용자 메시지와 관련도가 높은 조각을 불러온다(임베딩 코사인 유사도, 없으면 키워드 겹침, 검색어는 memoryQuery).
 * 지시문·글자 수 맞추기는 memory-text.ts에 있다.
 */

// 요약 자료에는 본문만 넣는다: 상태 태그·생각은 빼고, 고정 상태창 태그(<hud …/>)는 상태창을 켠 작품만 뺀다.
const stripStatus = (t: string, statusWindow: boolean) =>
  withoutStatusWindow(t.replace(/<status[^>]*>/gi, "").replace(/<think>[\s\S]*?<\/think>/gi, ""), statusWindow).trim();

/** 요약에 쓰는 이름. cast: 인물 카드 명단 (있으면 답변의 화자 표시를 `이름: ` 으로 바꿔 누가 한 말인지 요약 모델에 알린다) */
export type MemoryNames = { user: string; char: string; cast?: readonly Pick<CastMember, "name" | "aliases">[] };

/** 인물 카드가 있는 작품: 캐릭터 답변 속 `이름: ` 줄이 누구인지 알린다 (없으면 빈 글이라 요약 지시가 이전과 같다) */
function castLine(names: MemoryNames) {
  const cast = names.cast?.map((m) => m.name.trim()).filter(Boolean) ?? [];
  return cast.length ? `\n캐릭터 답변 속 다른 등장인물(대사 앞에 이름): ${cast.join(", ")}` : "";
}

/** 요약에 넣을 대화. 사용자 메시지는 단축어 명령을 뺀다(제작자 단축어는 메시지에 남긴 기록으로 찾는다) */
function transcript(rows: { role: string; content: string; meta?: MessageMeta }[], names: MemoryNames, statusWindow: boolean) {
  return rows
    .map((r) =>
      r.role === "user"
        ? `${names.user}: ${withoutCommand(r.content, r.meta?.command ? [r.meta.command] : []).trim()}`
        : `${names.char}: ${castNamedText(stripStatus(r.content, statusWindow), names.cast, names.char, names.user)}`,
    )
    .join("\n\n");
}

/** 이 방 캐릭터가 고정 상태창을 켰는가 (요약 자료에서 상태창 태그를 뺄지) */
async function roomStatusWindowOn(roomId: string) {
  const [row] = await db
    .select({ config: sql<StatusWindowConfig | null>`${characters.chatSettings}->'statusWindow'` })
    .from(chatRooms)
    .innerJoin(characters, eq(characters.id, chatRooms.characterId))
    .where(eq(chatRooms.id, roomId));
  return Boolean(activeStatusWindow(row?.config));
}

/**
 * 보조 모델로 maxChars자 이내 요약을 만든다.
 * 출력 토큰 상한은 글자 수에 맞춘다(예전 1,200토큰 고정은 한국어 약 1,600자에서 끊겼다).
 * 상한에 걸려 끊겼으면 미완성 줄을 뺀다. 모델은 글자 수 지시를 넘기기 쉬워 fit으로 맞춘다
 * (기본은 줄 끝에서 자르기, 메모리북은 오래된 줄거리부터 빼기).
 */
async function summarize(
  instruction: string,
  body: string,
  maxChars: number,
  usage: UsageScope,
  fit: (text: string, maxChars: number) => string = clipToChars,
  revalidate?: () => Promise<void>,
) {
  if (mobileConsentScope() && !(await trialMemoryConsent(usage.roomId))) return "";
  if (isMockMode()) return `(모의 요약) ${body.replace(/\s+/g, " ").slice(0, Math.min(maxChars, 200))}`;
  const { model, providerOptions } = utilityModel();
  const result = await generateTextWithUsage(
    {
      model,
      instructions: MEMORY_SUMMARY_INSTRUCTIONS,
      prompt: `${instruction}\n\n${body}`,
      temperature: 0.3,
      maxOutputTokens: summaryMaxTokens(maxChars),
      ...(revalidate ? { abortSignal: AbortSignal.timeout(22_000) } : {}),
      providerOptions,
    },
    { kind: "memory", ...usage },
    revalidate,
  );
  let text = result.text.trim();
  if (result.finishReason === "length") {
    console.warn("[memory] summary hit the output limit", { maxChars, chars: text.length });
    text = dropUnfinishedLine(text);
  }
  return fit(text, maxChars);
}

// ── 메모리북 ────────────────────────────────────────────────────────────

/** 새 메시지가 충분히 쌓였으면 메모리북을 갱신한다. 갱신했으면 true. */
export async function refreshMemoryBook(room: ChatRoom, names: MemoryNames, force = false,
  mobile?: { principal: Principal; versionId: string; consentSeq: number }) {
  if (!force && !room.memoryBookAuto) return false;
  const rows = await db
    .select({ id: messages.id, role: messages.role, content: messages.content, meta: messages.meta, createdAt: messages.createdAt })
    .from(messages)
    .where(and(eq(messages.roomId, room.id), room.memoryBookUntil ? gt(messages.createdAt, room.memoryBookUntil) : undefined))
    .orderBy(asc(messages.createdAt), asc(messages.id))
    .limit(120);
  if (!rows.length || (!force && rows.length < MEMORY_BOOK_INTERVAL)) return false;

  const eligible = async (tx: Executor) => {
    const allowed = await readRoom(tx, room.userId, room.id);
    if (!allowed || allowed.activeGeneration || allowed.seq !== room.eventSeq || allowed.memory !== room.memoryBook) return false;
    if (mobile) {
      const [head] = await tx.select().from(consentHeads).where(and(eq(consentHeads.userId, room.userId),
        eq(consentHeads.topic, "chat_memory")));
      if (allowed.versionId !== mobile.versionId || mobile.consentSeq !== head?.seq ||
        await mobileGate(tx, room.userId, "chat_memory") || !await lockFamily(tx, mobile.principal)) return false;
    }
    const byId = new Map(allowed.messages.map(m => [m.id, m]));
    return rows.every(row => byId.get(row.id)?.text === projectedText(row.role, row.content));
  };
  const safe = mobileConsentScope() && await db.transaction(eligible);
  if (mobile && !safe) return false;
  const lines = mobile ? rows.map(row => ({ role: row.role, content: projectedText(row.role, row.content) })) : rows;
  const summary = await summarize(
    memoryBookInstruction(room.memoryBook, MEMORY_BOOK_MAX),
    `[발화자 구분]\n사용자: ${names.user}\n캐릭터: ${names.char}${castLine(names)}\n\n[새 대화]\n${transcript(lines, names, await roomStatusWindowOn(room.id))}`,
    MEMORY_BOOK_MAX,
    { roomId: room.id, userId: room.userId, characterId: room.characterId },
    fitMemoryBook,
    mobile ? async () => {
      if (!(await db.transaction(eligible))) throw Error("restricted");
    } : undefined,
  );
  if (!summary || (mobile && classify(summary) !== "allow")) return false;
  const next = { memoryBook: summary, memoryBookUntil: rows[rows.length - 1].createdAt };
  if (!mobileConsentScope()) {
    await db.update(chatRooms).set(next).where(eq(chatRooms.id, room.id));
    return true;
  }
  return db.transaction(async tx => {
    const [current] = await tx.select().from(chatRooms).where(eq(chatRooms.id, room.id)).for("update");
    if (!current || current.eventSeq !== room.eventSeq || current.memoryBook !== room.memoryBook ||
      current.memoryBookUntil?.getTime() !== room.memoryBookUntil?.getTime() || (!force && !current.memoryBookAuto)) return false;
    const share = safe && await eligible(tx);
    if (mobile && !share) return false;
    await tx.update(chatRooms).set(next).where(eq(chatRooms.id, room.id));
    if (share && !await approveMemory(tx, room.id, summary) && mobile) throw Error("memory_source");
    return true;
  });
}

// ── 세부기억 ────────────────────────────────────────────────────────────

/** 아직 조각으로 만들지 않은 대화를 MEMORY_CHUNK_MESSAGES개씩 요약한다 (한 번에 최대 maxChunks개). */
export async function buildMemoryChunks(roomId: string, names: MemoryNames, maxChunks = 3) {
  const [last] = await db
    .select({ endAt: roomMemories.endAt })
    .from(roomMemories)
    .where(eq(roomMemories.roomId, roomId))
    .orderBy(desc(roomMemories.endAt))
    .limit(1);
  const rows = await db
    .select({ role: messages.role, content: messages.content, meta: messages.meta, createdAt: messages.createdAt })
    .from(messages)
    .where(and(eq(messages.roomId, roomId), last ? gt(messages.createdAt, last.endAt) : undefined))
    .orderBy(asc(messages.createdAt), asc(messages.id))
    .limit(MEMORY_CHUNK_MESSAGES * maxChunks);

  const windows: (typeof rows)[] = [];
  for (let i = 0; i + MEMORY_CHUNK_MESSAGES <= rows.length; i += MEMORY_CHUNK_MESSAGES) {
    windows.push(rows.slice(i, i + MEMORY_CHUNK_MESSAGES));
  }
  if (!windows.length) return 0;

  const statusWindow = await roomStatusWindowOn(roomId);
  const contents: string[] = [];
  for (const w of windows) {
    const content = await summarize(
      `아래 대화 구간을 ${MEMORY_CHUNK_MAX_CHARS}자 이내로 요약하라. 누가 무엇을 했고 어떤 감정·관계 변화가 있었는지, 장소와 시점을 포함한다.`,
      transcript(w, names, statusWindow),
      MEMORY_CHUNK_MAX_CHARS,
      { roomId },
    );
    // 요약이 비면 이후 구간은 다음 기회에 이어서 만든다 (순서가 끊기지 않도록).
    if (!content) break;
    contents.push(content);
  }
  if (!contents.length) return 0;
  const embeddings = await embedTexts(contents, roomId);
  // 동시에 두 번 실행돼도 (roomId, endAt) 유니크 인덱스로 같은 구간이 중복되지 않는다.
  const inserted = await db
    .insert(roomMemories)
    .values(
      contents.map((content, i) => ({
        roomId,
        content,
        startAt: windows[i][0].createdAt,
        endAt: windows[i][windows[i].length - 1].createdAt,
        embedding: embeddings?.[i] ?? null,
      })),
    )
    .onConflictDoNothing()
    .returning({ id: roomMemories.id });
  return inserted.length;
}

async function embedTexts(values: string[], roomId: string): Promise<number[][] | null> {
  if (isMockMode() || !values.length || mobileConsentScope()) return null;
  try {
    const { embeddings, usage } = await embedMany({ model: embeddingModel(), values });
    await recordUsage({ kind: "embedding", roomId, modelId: embeddingModelId(), promptTokens: usage.tokens });
    return embeddings;
  } catch (err) {
    console.error("[memory] embedding failed", err);
    await recordUsage({ kind: "embedding", roomId, modelId: embeddingModelId(), ok: false, billed: false, note: failureNote(err) });
    return null;
  }
}

export async function reembedMemory(roomId: string, id: string, content: string) {
  const vectors = await embedTexts([content], roomId);
  await db.update(roomMemories).set({ content, embedding: vectors?.[0] ?? null }).where(eq(roomMemories.id, id));
}

function cosine(a: number[], b: number[]) {
  let dot = 0;
  let na = 0;
  let nb = 0;
  for (let i = 0; i < Math.min(a.length, b.length); i++) {
    dot += a[i] * b[i];
    na += a[i] * a[i];
    nb += b[i] * b[i];
  }
  return na && nb ? dot / Math.sqrt(na * nb) : 0;
}

function keywordScore(query: string, text: string) {
  const words = new Set(query.toLowerCase().split(/[\s.,!?'"“”‘’*()~]+/).filter((w) => w.length >= 2));
  if (!words.size) return 0;
  const hay = text.toLowerCase();
  let hits = 0;
  for (const w of words) if (hay.includes(w)) hits++;
  return hits / words.size;
}

/** 기억 조각마다 query와의 관련도 점수를 매긴다 (임베딩 코사인 유사도, 없으면 키워드 겹침). */
async function scoreMemories(roomId: string, candidates: RoomMemory[], query: string): Promise<{ m: RoomMemory; score: number }[]> {
  const withVectors = candidates.filter((m) => Array.isArray(m.embedding) && m.embedding.length);
  let queryVector: number[] | null = null;
  if (withVectors.length && !mobileConsentScope() && !isMockMode() && query.trim()) {
    try {
      const result = await embed({ model: embeddingModel(), value: query.slice(0, 2000) });
      queryVector = result.embedding;
      await recordUsage({ kind: "embedding", roomId, modelId: embeddingModelId(), promptTokens: result.usage.tokens });
    } catch (err) {
      console.error("[memory] query embedding failed", err);
      await recordUsage({ kind: "embedding", roomId, modelId: embeddingModelId(), ok: false, billed: false, note: failureNote(err) });
    }
  }
  if (queryVector) {
    const qv = queryVector;
    return candidates.map((m) => ({
      m,
      score: m.embedding?.length ? cosine(qv, m.embedding) : keywordScore(query, m.content) * 0.5,
    }));
  }
  return candidates.map((m) => ({ m, score: keywordScore(query, m.content) }));
}

/**
 * 최근 대화(query)와 관련된 기억 조각을 고른다.
 * before: 이 시각 이후 대화는 이미 문맥에 들어가므로 그 전 구간 조각만 고른다.
 */
export async function retrieveMemories(roomId: string, query: string, limit: number, before?: Date) {
  const all = await db
    .select()
    .from(roomMemories)
    .where(eq(roomMemories.roomId, roomId))
    .orderBy(asc(roomMemories.endAt));
  const candidates = before ? all.filter((m) => m.endAt < before) : all;
  if (!candidates.length || limit <= 0) return [];

  const scored = await scoreMemories(roomId, candidates, query);
  // 점수가 같으면 최근 조각을 우선한다.
  return scored
    .map((s, i) => ({ ...s, i }))
    .sort((a, b) => b.score - a.score || b.i - a.i)
    .slice(0, limit)
    .map((s) => s.m)
    .sort((a, b) => a.endAt.getTime() - b.endAt.getTime());
}

/**
 * 전체 기억 목록 (세부기억 패널).
 * - relevance + query: 검색어와 관련도가 높은 순 (답변할 때 쓰는 것과 같은 방식)
 * - latest/oldest: 검색어가 있으면 내용에 포함된 조각만, 시간순 정렬
 */
export async function searchMemories(roomId: string, opts: { query?: string; sort: "latest" | "oldest" | "relevance"; limit?: number }) {
  const all = await db
    .select()
    .from(roomMemories)
    .where(eq(roomMemories.roomId, roomId))
    .orderBy(asc(roomMemories.endAt));
  const query = opts.query?.trim() ?? "";
  const limit = opts.limit ?? 200;
  if (opts.sort === "relevance" && query) {
    const scored = await scoreMemories(roomId, all, query);
    return scored
      .sort((a, b) => b.score - a.score || b.m.endAt.getTime() - a.m.endAt.getTime())
      .slice(0, limit)
      .map((s) => s.m);
  }
  const needle = query.toLowerCase();
  const filtered = needle ? all.filter((m) => m.content.toLowerCase().includes(needle)) : all;
  const sorted = opts.sort === "oldest" ? filtered : [...filtered].reverse();
  return sorted.slice(0, limit);
}

/** 기억 조각 하나를 해당 구간 메시지로 다시 요약한다. 구간 메시지가 모두 지워졌으면 null */
export async function resummarizeMemory(roomId: string, id: string, names: MemoryNames) {
  const [memory] = await db
    .select()
    .from(roomMemories)
    .where(and(eq(roomMemories.id, id), eq(roomMemories.roomId, roomId)));
  if (!memory) return null;
  const rows = await db
    .select({ role: messages.role, content: messages.content, meta: messages.meta, createdAt: messages.createdAt })
    .from(messages)
    .where(and(eq(messages.roomId, roomId), gte(messages.createdAt, memory.startAt), lte(messages.createdAt, memory.endAt)))
    .orderBy(asc(messages.createdAt), asc(messages.id))
    .limit(MEMORY_CHUNK_MESSAGES * 2);
  if (!rows.length) return null;
  const content = await summarize(
    `아래 대화 구간을 ${MEMORY_CHUNK_MAX_CHARS}자 이내로 요약하라. 누가 무엇을 했고 어떤 감정·관계 변화가 있었는지, 장소와 시점을 포함한다.`,
    transcript(rows, names, await roomStatusWindowOn(roomId)),
    MEMORY_CHUNK_MAX_CHARS,
    { roomId },
  );
  if (!content) return null;
  await reembedMemory(roomId, id, content);
  return content;
}

/** 세부기억을 켠 직후: 지금까지의 대화를 조각으로 만든다 (최대 rounds × 3개). */
export async function backfillMemoryChunks(roomId: string, names: MemoryNames, rounds = 10) {
  let total = 0;
  for (let i = 0; i < rounds; i++) {
    const made = await buildMemoryChunks(roomId, names, 3);
    total += made;
    if (made === 0) break;
  }
  return total;
}

/** 유저노트 "대화 요약으로 작성": 지금까지의 대화를 노트로 쓸 수 있게 정리한다. */
export async function summarizeForUserNote(roomId: string, names: MemoryNames, maxChars: number) {
  const rows = await db
    .select({ role: messages.role, content: messages.content, meta: messages.meta, createdAt: messages.createdAt })
    .from(messages)
    .where(eq(messages.roomId, roomId))
    .orderBy(desc(messages.createdAt), desc(messages.id))
    .limit(160);
  if (!rows.length) return "";
  rows.reverse();
  return summarize(
    [
      `아래 대화를 바탕으로 ${withJosa(names.char, "가")} 앞으로도 꼭 기억해야 할 내용을 ${summaryTargetChars(maxChars).toLocaleString()}자 안팎(최대 ${maxChars.toLocaleString()}자)의 메모로 정리하라.`,
      `- ${withJosa(names.user, "와")} ${names.char}의 관계, 서로 알게 된 사실, 약속, 현재 상황을 항목별로 '- '로 시작해 쓴다.`,
      "- 대사를 옮기지 말고 사실만 짧게 쓴다. 모든 문장에 주어를 쓴다(누가 누구에게 무엇을).",
    ].join("\n"),
    transcript(rows, names, await roomStatusWindowOn(roomId)),
    maxChars,
    { roomId },
  );
}

export async function memoryCount(roomId: string) {
  const [row] = await db.select({ value: count() }).from(roomMemories).where(eq(roomMemories.roomId, roomId));
  return row?.value ?? 0;
}

export async function getMemoriesByIds(roomId: string, ids: string[]) {
  if (!ids.length) return [];
  return db
    .select()
    .from(roomMemories)
    .where(and(eq(roomMemories.roomId, roomId), inArray(roomMemories.id, ids)));
}
