import { and, desc, eq, sql } from "drizzle-orm";
import { after } from "next/server";
import { createUIMessageStream, createUIMessageStreamResponse, streamText, toUIMessageStream } from "ai";
import { nanoid } from "nanoid";
import { z } from "zod";
import { db } from "@/db";
import { characters, chatRooms, messages } from "@/db/schema";
import { resolveModel } from "@/lib/ai/models";
import { withFormatReminder } from "@/lib/ai/prompt";
import { languageModel, veniceOptions } from "@/lib/ai/provider";
import { failureNote, recordUsage, textUsage } from "@/lib/ai/usage";
import { checkBadges } from "@/lib/badges";
import { findEmotionImage, parseAssistantText, parseShortcut } from "@/lib/chat-format";
import { chatBlock } from "@/lib/chat/access";
import { buildChatContext, resolvePersona, resolveUserNote } from "@/lib/chat/context";
import { buildMemoryChunks, refreshMemoryBook } from "@/lib/chat/memory";
import { messageCost } from "@/lib/chat/pricing";
import { resolveSceneImage } from "@/lib/chat/scene-image";
import { CHAT_MESSAGE_MAX, FREE_DAILY_LIMIT, OUTPUT_LEVELS, POINT_NAME } from "@/lib/config";
import { isSuspended } from "@/lib/moderation";
import { activePasses } from "@/lib/passes";
import { maybeAutoRecharge } from "@/lib/payments";
import { InsufficientPointsError, kstDay, refundPoints, spendPoints, type SpendResult } from "@/lib/points";
import { getCharacter } from "@/lib/queries/characters";
import { getRoomForUser } from "@/lib/queries/chats";
import { rateLimit } from "@/lib/rate-limit";
import { canSeeAdult, getCurrentUser } from "@/lib/session";
import { isBlockedBy } from "@/lib/moderation";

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
  outputLevel: z.coerce.number().int().min(1).max(4).default(2),
  thinkingLevel: z.enum(["none", "low", "medium", "high"]).default("none"),
  memoryLimit: z.coerce.number().int().min(10).max(200).default(40),
  language: z.enum(["ko", "en", "ja", "zh"]).default("ko"),
  /** 빈 입력으로 이야기 이어 쓰기 */
  continueStory: z.boolean().optional(),
  /** 재생성 방향 */
  direction: z.string().trim().max(300).optional(),
  /** 입력창 이미지 토글: 이번 답변을 장면 이미지로 그릴 수 있게 쓰게 한다 (생성은 답변 뒤 클라이언트가 요청) */
  withImage: z.boolean().optional(),
});

const errorResponse = (status: number, error: string, code?: string) => Response.json({ error, code }, { status });

export async function POST(req: Request) {
  const current = await getCurrentUser();
  if (!current) return errorResponse(401, "로그인이 필요합니다", "UNAUTHORIZED");
  if (isSuspended(current)) return errorResponse(403, "이용이 정지된 계정이라 지금은 대화할 수 없어요. 고객센터에 문의해 주세요.", "SUSPENDED");
  if (!(await rateLimit(`chat:${current.id}`, 20, 60))) {
    return errorResponse(429, "메시지를 너무 빨리 보내고 있어요. 잠시 후 다시 시도해 주세요.", "RATE_LIMIT");
  }

  const parsed = bodySchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return errorResponse(400, "잘못된 요청입니다");
  const body = parsed.data;

  const room = await getRoomForUser(body.roomId, current.id);
  if (!room) return errorResponse(404, "대화방을 찾을 수 없습니다");
  const character = await getCharacter(room.characterId);
  if (!character) return errorResponse(403, "대화할 수 없는 캐릭터입니다", "CHAT_DISABLED");
  const block = chatBlock(character, current);
  if (block) return errorResponse(403, block.message, block.code === "suspended" ? "SUSPENDED" : "CHAT_DISABLED");
  if (character.creatorId !== current.id && (await isBlockedBy(character.creatorId, current.id))) {
    return errorResponse(403, "제작자의 요청으로 이 캐릭터와 대화할 수 없어요", "CHAT_DISABLED");
  }
  if (body.message && parseShortcut(body.message.text).multiple) {
    return errorResponse(400, "단축어는 한 메시지에 하나만 쓸 수 있어요");
  }

  const model = await resolveModel(body.modelId ?? room.modelId ?? character.recommendedModel);
  // 제작자 권장 설정이 있으면 그 값을 쓴다.
  const outputLevel = character.chatSettings?.outputLevel ?? body.outputLevel;
  const level = OUTPUT_LEVELS.find((l) => l.value === outputLevel) ?? OUTPUT_LEVELS[1];
  const thinking = model.supportsReasoning
    ? ((character.chatSettings?.thinkingLevel as typeof body.thinkingLevel | undefined) ?? body.thinkingLevel)
    : "none";

  const [passes, note] = await Promise.all([activePasses(current.id), resolveUserNote(room)]);
  const passKinds = passes.filter((p) => p.startsAt <= new Date()).map((p) => p.kind);
  const memoryChunks = room.detailedMemory && passKinds.includes("memory_plus") ? room.memoryChunks : 0;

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
    // 다시 만들 답변이 없으면 과금하지 않고 거절한다.
    if (!regenerateTarget) return errorResponse(400, "다시 생성할 답변이 없어요");
  } else if (!body.message && !body.continueStory) {
    return errorResponse(400, "메시지를 입력하세요");
  }
  // 이어쓰기는 사용자 메시지 없이 요청할 때만 쓴다.
  const continueStory = !body.message && body.trigger === "submit-message" && Boolean(body.continueStory);

  if (body.message) {
    const exists = await db.select({ id: messages.id }).from(messages).where(eq(messages.id, body.message.id));
    if (exists.length) return errorResponse(409, "이미 전송된 메시지입니다");
    await db.insert(messages).values({ id: body.message.id, roomId: room.id, role: "user", content: body.message.text });
  }
  // 차감 전에 실패하면 방금 저장한 사용자 메시지를 되돌린다.
  const rollbackUserMessage = async () => {
    if (body.message) await db.delete(messages).where(and(eq(messages.id, body.message.id), eq(messages.roomId, room.id)));
  };

  const persona = await resolvePersona(room, current.name);
  const allowAdult = canSeeAdult(current) && character.isAdult;
  // 성인 장면 모드면 대화 모델이 답변 중 이미지 자리를 고르고, 화면이 그 자리에 이미지를 자동으로 그린다.
  const inlineImages = room.imagesEnabled && allowAdult && (await resolveSceneImage(character, allowAdult)).explicit;
  const { system, turns, names, appliedMemoryIds, lorebookApplied } = await buildChatContext({
    room,
    character,
    persona,
    excludeMessageId: regenerateTarget?.id,
    memoryLimit: body.memoryLimit,
    outputLevel: level.value,
    allowAdult,
    inlineImages,
    language: body.language,
    memoryChunks,
    continueStory,
    direction: regenerateTarget ? body.direction : undefined,
    imageRequested: Boolean(body.withImage) && room.imagesEnabled && !regenerateTarget,
  });

  const price = messageCost({
    model,
    outputLevel: level.value,
    unlimitedPass: passKinds.includes("unlimited"),
    noteExtended: note.extended,
    memoryChunks,
    lorebookApplied,
  });

  // 무료 응답 횟수는 메시지 행이 아니라 지울 수 없는 카운터로 센다 (재생성·삭제로 되돌릴 수 없게).
  if (model.cost === 0 && price.total === 0 && !(await rateLimit(`free:${current.id}:${kstDay()}`, FREE_DAILY_LIMIT, 90_000))) {
    await rollbackUserMessage();
    return errorResponse(429, `무료 모델은 하루 ${FREE_DAILY_LIMIT}회까지 쓸 수 있어요. 다른 모델을 골라 주세요.`, "FREE_LIMIT");
  }

  let spent: SpendResult;
  try {
    spent = await spendPoints(current.id, price.total, "chat", `${character.name} · ${model.name}`, {
      bonusOnly: character.nonCommercial,
      characterId: character.id,
    });
  } catch (err) {
    await rollbackUserMessage();
    if (err instanceof InsufficientPointsError) {
      return errorResponse(
        402,
        character.nonCommercial
          ? `이 캐릭터는 보너스 ${POINT_NAME}이나 무료 모델로만 대화할 수 있어요. (필요 ${err.required}, 보너스 ${err.balance})`
          : `${POINT_NAME}이 부족해요. (필요 ${err.required}, 보유 ${err.balance})`,
        character.nonCommercial ? "BONUS_ONLY" : "INSUFFICIENT_POINTS",
      );
    }
    throw err;
  }
  let refunded = false;
  const refund = async () => {
    if (refunded || price.total === 0) return;
    refunded = true;
    await refundPoints(current.id, spent, `응답 실패 환불 · ${model.name}`, { characterId: character.id });
  };

  const assistantId = regenerateTarget?.id ?? `m_${nanoid(18)}`;
  const usageTag = {
    kind: regenerateTarget ? "regenerate" : "chat",
    userId: current.id,
    roomId: room.id,
    characterId: character.id,
    messageId: assistantId,
    modelId: model.id,
  } as const;

  let markDone: (saved: boolean) => void = () => {};
  const done = new Promise<boolean>((resolve) => (markDone = resolve));
  // 스트림 중간 오류가 나면 SDK가 onError(환불) 뒤 onEnd를 부분 텍스트로 다시 부른다. 그때는 저장하지 않는다.
  let streamFailed = false;

  const persist = async (raw: string) => {
    const text = raw.trim();
    if (!text) {
      await refund();
      return false;
    }
    const { meta } = parseAssistantText(text);
    const charge = { meta, modelId: model.id, cost: price.total, paidCost: spent.paid, appliedMemoryIds };
    if (regenerateTarget) {
      const previous = regenerateTarget.variants.length ? regenerateTarget.variants : [regenerateTarget.content];
      // 이전 답변에 붙은 장면 이미지는 대화에서만 빼고 앨범에는 남긴다.
      await db
        .update(messages)
        .set({
          content: text,
          variants: [...previous, text],
          audio: null,
          attachments: [],
          ...charge,
          // 재생성 비용도 크리에이터 정산에 들어가도록 누적한다.
          cost: sql`${messages.cost} + ${price.total}`,
          paidCost: sql`${messages.paidCost} + ${spent.paid}`,
        })
        .where(eq(messages.id, regenerateTarget.id));
    } else {
      await db.insert(messages).values({ id: assistantId, roomId: room.id, role: "assistant", content: text, variants: [text], ...charge });
    }
    // 비공개 에셋의 감정이 답변에 나오면 이 방에서 해금한다.
    const emotionImage = findEmotionImage(character.images, meta.emotion);
    const unlock = emotionImage?.hidden && !room.unlockedImages.includes(emotionImage.id) ? JSON.stringify([emotionImage.id]) : null;
    await db
      .update(chatRooms)
      .set({
        lastMessageAt: new Date(),
        modelId: model.id,
        messageCount: sql`(select count(*)::int from ${messages} where ${messages.roomId} = ${room.id})`,
        ...(unlock
          ? {
              unlockedImages: sql`case when ${chatRooms.unlockedImages} @> ${unlock}::jsonb then ${chatRooms.unlockedImages} else ${chatRooms.unlockedImages} || ${unlock}::jsonb end`,
            }
          : {}),
      })
      .where(and(eq(chatRooms.id, room.id), eq(chatRooms.userId, current.id)));
    if (body.message) {
      await db
        .update(characters)
        .set({ chatCount: sql`${characters.chatCount} + 1` })
        .where(eq(characters.id, character.id));
    }
    return true;
  };

  // 응답이 끝난 뒤: 장기 기억 갱신, 배지 확인, 자동 충전
  after(async () => {
    const saved = await done;
    if (!saved) return;
    try {
      const [fresh] = await db.select().from(chatRooms).where(eq(chatRooms.id, room.id));
      if (fresh) await refreshMemoryBook(fresh, names);
      if (memoryChunks > 0) await buildMemoryChunks(room.id, names);
    } catch (err) {
      console.error("[chat] memory update failed", err);
    }
    if (body.message) await checkBadges(current.id, "chat");
    if (price.total > 0) await maybeAutoRecharge(current.id, spent.balance);
  });

  const stream = createUIMessageStream({
    execute: ({ writer }) => {
      writer.write({ type: "start", messageId: assistantId });
      writer.write({
        type: "data-points",
        data: {
          balance: spent.balance,
          cost: price.total,
          modelId: model.id,
          appliedMemories: appliedMemoryIds.length,
          lorebookApplied,
        },
        transient: true,
      });

      const result = streamText({
        model: languageModel(model.id),
        instructions: system,
        messages: withFormatReminder(turns, character.images, { photos: room.imagesEnabled, inlineImages }),
        temperature: 0.9,
        maxOutputTokens: level.maxTokens + (thinking === "none" ? 0 : 2000),
        providerOptions: veniceOptions({ thinking, supportsReasoning: model.supportsReasoning }),
        onEnd: async (event) => {
          // 스트림 오류는 onError가 이미 원가를 남겼다 (이때 onEnd에는 사용량이 없다).
          if (streamFailed || refunded || (event as { finishReason?: string }).finishReason === "error") {
            markDone(false);
            return;
          }
          let saved = false;
          try {
            saved = await persist(event.text);
          } catch (err) {
            console.error("[chat] persist failed", err);
            // 저장하지 못한 답변은 돌려준다.
            await refund().catch((e) => console.error("[chat] refund failed", e));
          }
          await recordUsage({
            ...usageTag,
            ...textUsage(event),
            chargedDrips: saved ? price.total : 0,
            paidDrips: saved ? spent.paid : 0,
            ok: saved,
            note: saved ? "" : event.text.trim() ? "save_failed" : "empty",
          });
          markDone(saved);
        },
        onError: async ({ error }) => {
          console.error("[chat] stream error", error);
          streamFailed = true;
          await refund();
          markDone(false);
          await recordUsage({ ...usageTag, ok: false, billed: false, note: failureNote(error) });
        },
      });
      // 클라이언트 연결이 끊겨도 끝까지 생성·저장한다.
      result.consumeStream();
      writer.merge(
        toUIMessageStream({
          stream: result.stream,
          sendStart: false,
          onError: () => "응답을 만들지 못했어요. 차감한 드립은 돌려드렸어요. 잠시 후 다시 시도해 주세요.",
        }),
      );
    },
    onError: (error) => {
      console.error("[chat]", error);
      // execute에서 동기 예외가 나도 환불하고 after()가 끝없이 기다리지 않게 한다.
      if (!streamFailed) {
        streamFailed = true;
        void refund().catch((e) => console.error("[chat] refund failed", e));
        markDone(false);
      }
      return "응답을 만들지 못했어요. 잠시 후 다시 시도해 주세요.";
    },
  });

  return createUIMessageStreamResponse({ stream });
}
