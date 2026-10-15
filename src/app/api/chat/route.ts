import { and, desc, eq, sql } from "drizzle-orm";
import { createUIMessageStream, createUIMessageStreamResponse, streamText, toUIMessageStream } from "ai";
import { nanoid } from "nanoid";
import { z } from "zod";
import { db } from "@/db";
import { characters, chatRooms, messages } from "@/db/schema";
import { resolveModel } from "@/lib/ai/models";
import { languageModel, veniceOptions } from "@/lib/ai/provider";
import { buildChatContext, freeRepliesToday, resolvePersona } from "@/lib/chat/context";
import { parseAssistantText } from "@/lib/chat-format";
import { CHAT_MESSAGE_MAX, FREE_DAILY_LIMIT, OUTPUT_LEVELS, POINT_NAME } from "@/lib/config";
import { grantPoints, InsufficientPointsError, spendPoints } from "@/lib/points";
import { canViewCharacter, getCharacter } from "@/lib/queries/characters";
import { getRoomForUser } from "@/lib/queries/chats";
import { canSeeAdult, getCurrentUser } from "@/lib/session";

export const maxDuration = 120;

const bodySchema = z.object({
  roomId: z.string().uuid(),
  trigger: z.enum(["submit-message", "regenerate-message"]),
  message: z
    .object({
      id: z.string().regex(/^[\w-]{1,64}$/),
      text: z.string().trim().min(1).max(CHAT_MESSAGE_MAX),
    })
    .optional(),
  modelId: z.string().max(100).nullish(),
  outputLevel: z.coerce.number().int().min(1).max(3).default(2),
  thinkingLevel: z.enum(["none", "low", "medium", "high"]).default("none"),
  memoryLimit: z.coerce.number().int().min(10).max(200).default(40),
});

const errorResponse = (status: number, error: string, code?: string) => Response.json({ error, code }, { status });

export async function POST(req: Request) {
  const current = await getCurrentUser();
  if (!current) return errorResponse(401, "로그인이 필요합니다", "UNAUTHORIZED");

  const parsed = bodySchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return errorResponse(400, "잘못된 요청입니다");
  const body = parsed.data;

  const room = await getRoomForUser(body.roomId, current.id);
  if (!room) return errorResponse(404, "대화방을 찾을 수 없습니다");
  const character = await getCharacter(room.characterId);
  if (!character || !canViewCharacter(character, current)) return errorResponse(403, "대화할 수 없는 캐릭터입니다");

  const model = await resolveModel(body.modelId ?? room.modelId ?? character.recommendedModel);
  if (model.cost === 0 && (await freeRepliesToday(current.id)) >= FREE_DAILY_LIMIT) {
    return errorResponse(429, `무료 모델은 하루 ${FREE_DAILY_LIMIT}회까지 쓸 수 있어요. 다른 모델을 골라 주세요.`, "FREE_LIMIT");
  }

  // 재생성: 방의 마지막 메시지가 캐릭터 답변이어야 한다.
  let regenerateTarget: typeof messages.$inferSelect | undefined;
  if (body.trigger === "regenerate-message") {
    const [last] = await db
      .select()
      .from(messages)
      .where(eq(messages.roomId, room.id))
      .orderBy(desc(messages.createdAt), desc(messages.id))
      .limit(1);
    if (last?.role === "assistant") regenerateTarget = last;
  } else if (!body.message) {
    return errorResponse(400, "메시지를 입력하세요");
  }

  // 포인트를 먼저 차감해 실패 시 DB가 어긋나지 않게 한다.
  let balance: number;
  try {
    balance = await spendPoints(current.id, model.cost, "chat", `${character.name} · ${model.name}`);
  } catch (err) {
    if (err instanceof InsufficientPointsError) {
      return errorResponse(402, `${POINT_NAME}이 부족해요. (필요 ${err.required}, 보유 ${err.balance})`, "INSUFFICIENT_POINTS");
    }
    throw err;
  }
  let refunded = false;
  const refund = async () => {
    if (refunded || model.cost === 0) return;
    refunded = true;
    await grantPoints(current.id, model.cost, "refund", `응답 실패 환불 · ${model.name}`);
  };

  if (body.message) {
    const exists = await db.select({ id: messages.id }).from(messages).where(eq(messages.id, body.message.id));
    if (exists.length) {
      await refund();
      return errorResponse(409, "이미 전송된 메시지입니다");
    }
    await db.insert(messages).values({ id: body.message.id, roomId: room.id, role: "user", content: body.message.text });
  }

  const persona = await resolvePersona(room, current.name);
  const level = OUTPUT_LEVELS.find((l) => l.value === body.outputLevel) ?? OUTPUT_LEVELS[1];
  const { system, turns } = await buildChatContext({
    room,
    character,
    persona,
    excludeMessageId: regenerateTarget?.id,
    memoryLimit: body.memoryLimit,
    outputLevel: level.value,
    allowAdult: canSeeAdult(current) && character.isAdult,
  });

  const assistantId = regenerateTarget?.id ?? `m_${nanoid(18)}`;
  const thinking = model.supportsReasoning ? body.thinkingLevel : "none";

  const persist = async (raw: string) => {
    const text = raw.trim();
    if (!text) {
      await refund();
      return;
    }
    const { meta } = parseAssistantText(text);
    if (regenerateTarget) {
      const previous = regenerateTarget.variants.length ? regenerateTarget.variants : [regenerateTarget.content];
      await db
        .update(messages)
        .set({ content: text, variants: [...previous, text], meta, modelId: model.id, cost: model.cost })
        .where(eq(messages.id, regenerateTarget.id));
    } else {
      await db.insert(messages).values({
        id: assistantId,
        roomId: room.id,
        role: "assistant",
        content: text,
        variants: [text],
        meta,
        modelId: model.id,
        cost: model.cost,
      });
    }
    await db
      .update(chatRooms)
      .set({
        lastMessageAt: new Date(),
        modelId: model.id,
        messageCount: sql`(select count(*)::int from ${messages} where ${messages.roomId} = ${room.id})`,
      })
      .where(and(eq(chatRooms.id, room.id), eq(chatRooms.userId, current.id)));
    if (body.message) {
      await db
        .update(characters)
        .set({ chatCount: sql`${characters.chatCount} + 1` })
        .where(eq(characters.id, character.id));
    }
  };

  const stream = createUIMessageStream({
    execute: ({ writer }) => {
      writer.write({ type: "start", messageId: assistantId });
      writer.write({ type: "data-points", data: { balance, cost: model.cost, modelId: model.id }, transient: true });

      const result = streamText({
        model: languageModel(model.id),
        instructions: system,
        messages: turns,
        temperature: 0.9,
        maxOutputTokens: level.maxTokens + (thinking === "none" ? 0 : 2000),
        providerOptions: veniceOptions({ thinking, supportsReasoning: model.supportsReasoning }),
        onEnd: async (event) => {
          try {
            await persist(event.text);
          } catch (err) {
            console.error("[chat] persist failed", err);
          }
        },
        onError: async ({ error }) => {
          console.error("[chat] stream error", error);
          await refund();
        },
      });
      // 클라이언트 연결이 끊겨도 끝까지 생성·저장한다.
      result.consumeStream();
      writer.merge(toUIMessageStream({ stream: result.stream, sendStart: false }));
    },
    onError: (error) => {
      console.error("[chat]", error);
      return "응답을 만들지 못했어요. 잠시 후 다시 시도해 주세요.";
    },
  });

  return createUIMessageStreamResponse({ stream });
}
