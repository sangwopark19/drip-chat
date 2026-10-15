import "server-only";
import { and, asc, count, eq, gte, isNotNull } from "drizzle-orm";
import { db } from "@/db";
import { chatRooms, messages, personas, type ChatRoom } from "@/db/schema";
import { buildSystemPrompt, scenarioOpening, type PromptTurn } from "@/lib/ai/prompt";
import type { OutputLevel } from "@/lib/config";
import { kstDay } from "@/lib/points";
import type { CharacterWithMeta } from "@/lib/queries/characters";

/** 방에 연결된 페르소나 → 기본 페르소나 → 닉네임 순으로 사용자 정체성을 정한다. */
export async function resolvePersona(room: Pick<ChatRoom, "personaId" | "userId">, fallbackName: string) {
  if (room.personaId) {
    const [p] = await db
      .select()
      .from(personas)
      .where(and(eq(personas.id, room.personaId), eq(personas.userId, room.userId)));
    if (p) return { name: p.name, description: p.description };
  }
  const [def] = await db
    .select()
    .from(personas)
    .where(and(eq(personas.userId, room.userId), eq(personas.isDefault, true)));
  if (def) return { name: def.name, description: def.description };
  return { name: fallbackName, description: "" };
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
  room: ChatRoom;
  character: CharacterWithMeta;
  persona: { name: string; description: string };
  /** 재생성 대상처럼 기록에서 뺄 메시지 */
  excludeMessageId?: string;
  memoryLimit: number;
  outputLevel: OutputLevel;
  allowAdult: boolean;
};

/** 시스템 프롬프트와 모델 입력 메시지를 만든다. */
export async function buildChatContext(opts: BuildOptions) {
  const rows = await db
    .select({ id: messages.id, role: messages.role, content: messages.content })
    .from(messages)
    .where(eq(messages.roomId, opts.room.id))
    .orderBy(asc(messages.createdAt), asc(messages.id));

  const history = rows.filter((r) => r.id !== opts.excludeMessageId);
  const windowed = history.slice(-opts.memoryLimit);
  const scenario = opts.character.scenarios[opts.room.scenarioIndex] ?? opts.character.scenarios[0] ?? null;
  const names = { user: opts.persona.name, char: opts.character.name };

  const turns: PromptTurn[] = windowed.map((r) => ({ role: r.role === "user" ? "user" : "assistant", content: r.content }));
  // 기억 범위 안에 대화 시작점이 들어오면 첫 장면도 함께 보낸다.
  const opening = scenarioOpening(scenario, names);
  if (opening && windowed.length === history.length) turns.unshift({ role: "assistant", content: opening });

  const system = buildSystemPrompt({
    character: opts.character,
    scenario,
    persona: opts.persona,
    userNote: opts.room.userNote,
    history: turns,
    outputLevel: opts.outputLevel,
    allowAdult: opts.allowAdult,
  });

  // 일부 모델은 첫 메시지가 user여야 하므로 대화 시작 신호를 넣는다.
  if (turns[0]?.role === "assistant") turns.unshift({ role: "user", content: "(대화를 시작합니다)" });

  return { system, turns, lastUserIndex: history.findLastIndex((r) => r.role === "user") };
}
