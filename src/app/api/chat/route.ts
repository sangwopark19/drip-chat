import { approveMessage, authorizeRoom, projectedText } from "@/lib/access/rooms";
import { classify } from "@/lib/mobile/safety";
import { and, desc, eq, sql } from "drizzle-orm";
import { after } from "next/server";
import { createUIMessageStreamResponse } from "ai";
import { nanoid } from "nanoid";
import { z } from "zod";
import { db } from "@/db";
import { characters, chatRooms, messages } from "@/db/schema";
import { adsConfig } from "@/lib/ads/shared";
import { resolveModel } from "@/lib/ai/models";
import { canUseEarlyModel, touchActivity } from "@/lib/club";
import { appendLayout, commandLayout, displayedReplyAssets } from "@/lib/reply-layout";
import { applyShortcut, contextPlacement, withFormatReminder, withSpeakerFormat } from "@/lib/ai/prompt";
import { languageModel, veniceOptions } from "@/lib/ai/provider";
import { roomCacheKey } from "@/lib/ai/venice-options";
import { replyMaxTokens, replyTargetChars } from "@/lib/ai/reply-budget";
import { statusWindowReserveTokens, usageWithoutStatusWindow } from "@/lib/ai/status-window-budget";
import { failureNote, recordUsage, textUsage } from "@/lib/ai/usage";
import { attendByChat, type Attendance } from "@/lib/attendance";
import { checkBadges } from "@/lib/badges";
import { commandRefOf, creatorCommands, parseCommand } from "@/lib/chat-commands";
import { ownImages } from "@/lib/cast-assets";
import { chatRoster } from "@/lib/cast-format";
import { findEmotionImage, parseAssistantText } from "@/lib/chat-format";
import { bodyImageOptions, NO_BODY_IMAGES } from "@/lib/chat-markdown";
import { countsTowardChatStats } from "@/lib/discover";
import { chatBlock } from "@/lib/chat/access";
import { buildChatContext, resolvePersona, resolveUserNote } from "@/lib/chat/context";
import { buildMemoryChunks, refreshMemoryBook } from "@/lib/chat/memory";
import { recoverChatCharges, reserveChatCharge, type PrepaidReply } from "@/lib/chat/charge-recovery";
import { claimGeneration, releaseGeneration } from "@/lib/chat/generation";
import { GENERATION_ID_PATTERN, type ChatStreamData, type GenerationInfo } from "@/lib/chat/generation-types";
import { memoryLimitFor, messageCost } from "@/lib/chat/pricing";
import { settleReplyCharge, type ReplySettlement } from "@/lib/chat/reply-charge";
import { emitRoomEvent } from "@/lib/chat/room-events";
import { runGeneration, type SaveEnd } from "@/lib/chat/run-generation";
import { resolveSceneImage } from "@/lib/chat/scene-image";
import { CHAT_MESSAGE_MAX, FREE_DAILY_LIMIT, POINT_NAME, type OutputMultiplier, type ThinkingEffort } from "@/lib/config";
import { FreeReplyGoneError, freeRepliesUsed } from "@/lib/free-replies";
import { chatOutputSettings, isOutputMultiplier, isThinkingEffort, veniceThinking } from "@/lib/model-output";
import { isSuspended } from "@/lib/moderation";
import { activePasses } from "@/lib/passes";
import { maybeAutoRecharge } from "@/lib/payments";
import {
  InsufficientPointsError,
  kstDay,
  type Executor,
} from "@/lib/points";
import { getCharacter } from "@/lib/queries/characters";
import { getRoomForUser, hasSentMessage } from "@/lib/queries/chats";
import { rateLimit } from "@/lib/rate-limit";
import { adultContentLevelFor, getCurrentUser } from "@/lib/session";
import { attendanceRules } from "@/lib/settings";
import { activeStatusWindow, readStatusWindow } from "@/lib/status-window";
import { publicImagePrefixes } from "@/lib/storage";
import { templateShowsImages } from "@/lib/system-template";
import { isBlockedBy } from "@/lib/moderation";

// 느린 모델의 긴 답변(Kimi K2.6 '보통' 약 2,000자에 80~115초, 2026-10-26 실측)도 끝까지 받도록 플랫폼 상한까지 둔다.
export const maxDuration = 300;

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
  /** 채팅 설정에서 고른 출력량 배수·생각 단계. 없으면 캐릭터 권장 최대 출력량(제작자 기본값)을 따른다 */
  outputMultiplier: z.custom<OutputMultiplier>(isOutputMultiplier).optional(),
  thinkingEffort: z.custom<ThinkingEffort>(isThinkingEffort).optional(),
  /** 화면이 보여 준 1회 차감액. 그보다 많이 받게 되면 차감하지 않고 새 값을 알린다 (없으면 확인하지 않는다: 배포 전에 열어 둔 화면) */
  quotedCost: z.number().int().nonnegative().optional(),
  memoryLimit: z.coerce.number().int().min(10).max(200).default(40),
  language: z.enum(["ko", "en", "ja", "zh"]).default("ko"),
  /** 빈 입력으로 이야기 이어 쓰기 */
  continueStory: z.boolean().optional(),
  /** 재생성 방향 */
  direction: z.string().trim().max(300).optional(),
  /** 입력창 이미지 토글: 이번 답변을 장면 이미지로 그릴 수 있게 쓰게 한다 (생성은 답변 뒤 클라이언트가 요청) */
  withImage: z.boolean().optional(),
  /** 화면이 출석 무료 답변으로 본 요청. 다른 화면에서 먼저 다 썼으면 말없이 차감하지 않고 거절한다 */
  freeReply: z.boolean().optional(),
  /** 화면이 이 회원의 첫 메시지일 수 있다고 본 요청 (광고 전환 '첫 대화'용). 서버가 메시지를 받을 때 다시 확인한다 */
  firstChat: z.boolean().optional(),
  /** 클라이언트가 만든 생성 ID (중단·이어보기에 쓴다). 없으면 서버가 만든다 */
  generationId: z.string().regex(GENERATION_ID_PATTERN).optional(),
});

/** attendance: 거절한 요청이라도 오늘 출석을 인정했으면 화면에 함께 알린다 */
const errorResponse = (status: number, error: string, code?: string, attendance?: Attendance | null) =>
  Response.json({ error, code, ...(attendance && { attendance: attendanceNotice(attendance) }) }, { status });

const attendanceNotice = ({ reward, attendanceBonus, stamp }: Attendance): ChatStreamData["attendance"] => ({ reward, attendanceBonus, stamp });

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
  // 단축어는 기본·이 작품 단축어를 통틀어 한 메시지에 하나만 쓴다. 제작자 단축어는 저장된 작품 설정에서만 찾는다.
  const commands = creatorCommands(character.chatSettings);
  const sentCommand = body.message ? parseCommand(body.message.text, commands) : null;
  let plan = commandLayout(sentCommand?.command?.kind === "creator" ? sentCommand.command.command : undefined);
  if (sentCommand?.multiple) {
    return errorResponse(400, "단축어는 한 메시지에 하나만 쓸 수 있어요");
  }

  // 아른 클럽 선공개 기간인 모델은 그 등급 이상만 쓴다. 아니면 쓸 수 있는 기본(또는 다음 순서) 모델로 답한다.
  const [model, passes, note] = await Promise.all([
    resolveModel(body.modelId ?? room.modelId ?? character.recommendedModel, {
      allow: (m) => canUseEarlyModel(m, current.clubTier),
    }),
    activePasses(current.id),
    resolveUserNote(room),
  ]);
  // 출력량·생각: 사용자가 채팅 설정에서 고른 값 → 캐릭터 권장 최대 출력량(제작자 기본값) 순이고 무료 모델은 1x·빠름이다.
  const output = chatOutputSettings({
    model,
    settings: character.chatSettings,
    requested: { multiplier: body.outputMultiplier, thinking: body.thinkingEffort },
  });
  // 프롬프트 확장(custom_plus) 캐릭터는 캐릭터 이미지(감정 이미지·본문 이미지 코드)를 대화에 쓰지 않는다.
  const showImages = templateShowsImages(character.systemTemplate);

  const passKinds = passes.filter((p) => p.startsAt <= new Date()).map((p) => p.kind);
  const memoryChunks = room.detailedMemory && passKinds.includes("memory_plus") ? room.memoryChunks : 0;
  // 이번 답변에 받을 전부. 답변을 만들기 전에 정해지고 답변 뒤에는 더 받지 않는다.
  const priceFor = (freeReply: boolean) =>
    messageCost({
      adminTest: room.adminTest,
      model,
      multiplier: output.multiplier,
      thinking: output.thinking,
      unlimitedPass: passKinds.includes("unlimited"),
      freeReply,
      noteExtended: note.extended,
      memoryChunks,
    });
  const regular = priceFor(false);
  // 출석 무료 답변으로 본 화면은 기본 차감을 뺀 값을 보낸다. 무료 횟수가 남았는지는 출석을 확인한 뒤(prepareReply) 따로 본다.
  const expected = body.freeReply ? priceFor(true).total : regular.total;
  if (body.quotedCost !== undefined && expected > body.quotedCost) {
    return errorResponse(
      409,
      `이번 답변의 값이 ${body.quotedCost}에서 ${expected}${POINT_NAME}으로 바뀌어 보내지 않았어요. 새 값을 확인하고 다시 보내 주세요.`,
      "PRICE_CHANGED",
    );
  }

  // 재생성: 방의 마지막 메시지가 캐릭터 답변이어야 한다.
  let regenerateTarget: typeof messages.$inferSelect | undefined;
  if (body.trigger === "regenerate-message") {
    const [last, previous] = await db
      .select()
      .from(messages)
      .where(eq(messages.roomId, room.id))
      .orderBy(desc(messages.createdAt), desc(messages.id))
      .limit(2);
    // 재생성은 직전 사용자 메시지에 기록된 ID와 현재 설정으로 푼다. 지난 후보의 모양은 바꾸지 않는다.
    const shortcut = previous?.role === "user"
      ? applyShortcut([{ role: "user", content: previous.content, command: previous.meta.command }], commands, { recorded: true })
      : undefined;
    plan = { format: shortcut?.format ?? "chat", ...(shortcut?.template && { template: shortcut.template }) };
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
  }
  // 광고 전환 '첫 대화': 화면이 물었을 때만, 이 메시지를 저장하기 전에 회원이 보낸 메시지가 하나도 없는지 확인한다.
  // 다른 탭·기기에서 먼저 보냈으면 처음이 아니다. 확인에 실패해도 대화는 그대로 진행한다.
  const firstChat =
    !room.adminTest && Boolean(body.firstChat && body.message) && adsConfig() !== null && !(await hasSentMessage(current.id).catch(() => true));

  // 차감 전에 생성 작업을 맡는다. 같은 방에 생성 중인 답변이 있으면(다른 탭·기기) 거절해 중복 차감을 막는다.
  const assistantId = regenerateTarget?.id ?? `m_${nanoid(18)}`;
  const { format } = plan;
  const generation: GenerationInfo = {
    id: body.generationId ?? `g-${nanoid(18)}`,
    kind: regenerateTarget ? "regenerate" : body.message ? "submit" : "continue",
    messageId: assistantId,
    withImage: Boolean(body.withImage),
    ...(format !== "chat" && { layout: plan }),
  };
  // 삭제된 방의 미완료 차감도 다음 대화의 잔액 확인 전에 복구한다.
  await recoverChatCharges({ userId: current.id });
  const claim = await claimGeneration({ ...generation, roomId: room.id });
  if (!claim.ok) {
    if (claim.reason === "busy") return errorResponse(409, "다른 화면에서 답변을 만들고 있어요. 끝나면 다시 보내 주세요.", "GENERATING");
    if (claim.reason === "cancelled") return errorResponse(409, "보내기 전에 멈췄어요", "STOPPED");
    return errorResponse(409, "이미 처리한 요청입니다", "DUPLICATE");
  }

  if (body.message) {
    // 제작자 단축어는 이름이 바뀌거나 지워져도 기록·칩이 남도록 단축어 기록을 함께 남긴다.
    const command = commandRefOf(sentCommand?.command ?? null);
    await db
      .insert(messages)
      .values({ id: body.message.id, roomId: room.id, role: "user", readerSubmit: !room.adminTest && generation.kind === "submit", content: body.message.text, ...(command ? { meta: { command } } : {}) });
  }
  // 차감 전에 실패하면 방금 저장한 사용자 메시지와 생성 기록을 되돌린다.
  const rollback = async () => {
    if (body.message) await db.delete(messages).where(and(eq(messages.id, body.message.id), eq(messages.roomId, room.id)));
    await releaseGeneration(generation.id, room.id);
  };

  // 장면 이미지를 만들 수 있는 방에서만 사진 장면(photo)·이미지 토글 지시를 넣는다 (2차 창작 캐릭터는 만들 수 없다).
  const sceneImages = room.imagesEnabled && !character.nonCommercial;
  // 제작자가 켠 고정 상태창 (없거나 꺼져 있으면 프롬프트·출력 상한·저장이 모두 이전과 같다)
  const statusWindow = character.chatSettings?.statusWindow;
  const statusWindowOn = Boolean(activeStatusWindow(statusWindow));

  /** 출석·무료 답변 확인 → 문맥 구성 → 무료 한도 확인 → 차감. 거절이면 Response */
  const prepareReply = async () => {
    // 그날 첫 대화면 차감 전에 출석부터 인정한다. 잔액이 없어도 출석 보상으로 이번 답변을 받을 수 있다.
    const day = kstDay();
    const rules = await attendanceRules(day);
    const { attended, record } = room.adminTest ? { attended: false, record: null } : await attendByChat(current, rules, day);
    const freeReplyGone = () =>
      errorResponse(
        409,
        `${attended ? "오늘 무료 답변을 모두 썼어요." : "오늘 출석하면 무료 답변을 받을 수 있어요."} 지금 다시 보내면 답변 1회에 ${regular.total.toLocaleString("ko-KR")}${POINT_NAME}이 차감돼요.`,
        "FREE_REPLY_GONE",
        record,
      );
    const freeRules = rules.free?.modelId === model.id ? rules.free : null;
    const [used, persona, adultLevel] = await Promise.all([
      freeRules && attended ? freeRepliesUsed(current.id, day) : 0,
      resolvePersona(room),
      adultContentLevelFor(current, character.isAdult),
    ]);
    const freeLeft = freeRules && attended ? freeRules.limit - used : 0;
    // 노골적 수위의 성인 장면 모드에서 본문 장면 이미지를 켠 방이면 대화 모델이 답변 중 이미지 자리를 고르고, 화면이 그 자리에 이미지를 자동으로 그린다.
    const inlineImages =
      sceneImages && room.inlineImages && adultLevel === "explicit" && (await resolveSceneImage(character, true)).explicit;
    const price = freeLeft > 0 ? priceFor(true) : regular;
    if (body.freeReply && !price.freeReply && price.base > 0) return freeReplyGone();
    const replyChars = replyTargetChars(model.id, output.multiplier);
    const built = await buildChatContext({
      room,
      character,
      persona,
      note,
      excludeMessageId: regenerateTarget?.id,
      memoryLimit: memoryLimitFor(model, body.memoryLimit),
      replyChars,
      shortReply: output.multiplier < 1,
      adultLevel,
      photos: sceneImages,
      inlineImages,
      statusWindow,
      language: body.language,
      memoryChunks,
      continueStory,
      direction: regenerateTarget ? body.direction : undefined,
      imageRequested: Boolean(body.withImage) && sceneImages && !regenerateTarget,
    });

    // 무료 응답 횟수는 메시지 행이 아니라 지울 수 없는 카운터로 센다 (재생성·삭제로 되돌릴 수 없게).
    if (!room.adminTest && model.cost === 0 && price.total === 0 && !(await rateLimit(`free:${current.id}:${kstDay()}`, FREE_DAILY_LIMIT, 90_000))) {
      return errorResponse(429, `무료 모델은 하루 ${FREE_DAILY_LIMIT}회까지 쓸 수 있어요. 다른 모델을 골라 주세요.`, "FREE_LIMIT");
    }

    let charge;
    try {
      charge = await reserveChatCharge({
        generationId: generation.id, roomId: room.id, userId: current.id,
        total: price.total, label: `${character.name} · ${model.name}`,
        bonusOnly: character.nonCommercial,
        characterId: character.id,
        freeReply: price.freeReply && freeRules ? { day, ...freeRules } : null,
      });
    } catch (err) {
      if (err instanceof FreeReplyGoneError) return freeReplyGone();
      if (err instanceof InsufficientPointsError) {
        return errorResponse(
          402,
          character.nonCommercial
            ? `이 캐릭터는 보너스 ${POINT_NAME}으로만 대화할 수 있어요. (필요 ${err.required}, 보너스 ${err.balance})`
            : `${POINT_NAME}이 부족해요. (필요 ${err.required}, 보유 ${err.balance})`,
          character.nonCommercial ? "BONUS_ONLY" : "INSUFFICIENT_POINTS",
          record,
        );
      }
      throw err;
    }
    return { ...built, inlineImages, replyChars, price, charge, attendance: record };
  };

  let prepared: Awaited<ReturnType<typeof prepareReply>>;
  try {
    prepared = await prepareReply();
  } catch (err) {
    await rollback().catch((e) => console.error("[chat] rollback failed", e));
    throw err;
  }
  if (prepared instanceof Response) {
    await rollback();
    return prepared;
  }
  const { system, context, turns, names, appliedMemoryIds, lorebookApplied, castLoaded, inlineImages, replyChars, price, charge, attendance } = prepared;
  // 생각 단계를 Venice 생각 수준으로 (생각을 지원하지 않는 모델은 끈다).
  const thinking = veniceThinking(output.thinking, model);

  // 이미 열려 있는 다른 화면(탭·기기)이 이 답변을 이어 받게 알린다. 알리지 못해도 답변은 만든다(새로고침하면 보인다).
  await emitRoomEvent(room.id, { type: "generation_start", generation, ...(body.message ? { userMessageId: body.message.id } : {}) }).catch(
    (err) => console.error("[chat] 방 이벤트를 남기지 못했어요", err),
  );

  const usageTag = {
    kind: regenerateTarget ? "regenerate" : "chat",
    userId: current.id,
    roomId: room.id,
    characterId: character.id,
    messageId: assistantId,
    modelId: model.id,
  } as const;

  /** 답변 뒤 차감 확정 결과 (답변을 저장했을 때만 쓴다) */
  let settled: ReplySettlement | null = null;

  /** 답변 저장과 차감 확정 (생성 기록을 끝내는 트랜잭션 안에서). 차감 내역을 돌려준다 */
  const persist = async (tx: Executor, text: string, end: SaveEnd, prepaid: PrepaidReply) => {
    // 인물 카드가 있는 작품만 상태 태그의 장면 인물(cast)과 이번에 불러온 카드(castLoaded)를 남긴다. 없는 작품의 meta는 지금과 같다.
    const parsed = parseAssistantText(text, { cast: character.cast, statusWindow: statusWindowOn });
    const answer = parsed.body;
    const meta = character.cast.length ? { ...parsed.meta, castLoaded } : parsed.meta;
    const layout = { ...plan, ...(format !== "chat" && (end.truncated || end.status === "stopped") && { incomplete: true }) };
    // 본문 이미지는 멀티 이미지 설정대로 화면에 보여 줄 것만 센다 (채팅 이미지 표시 여부와는 무관, 감정 이미지와 같음).
    // 프롬프트 확장 캐릭터는 본문 이미지 코드를 바꾸지 않아 글자로 센다.
    const bodyImages = showImages
      ? bodyImageOptions(character.images, publicImagePrefixes(), { imagesEnabled: true, multiImage: room.style.multiImage !== false })
      : NO_BODY_IMAGES;
    const reply = await settleReplyCharge(tx, {
      userId: current.id,
      characterId: character.id,
      modelId: model.id,
      fixed: price,
      // 상태창을 켠 작품이면 다 쓴 고정 상태창 태그는 본문 토큰·글자 수에 세지 않는다.
      usage: usageWithoutStatusWindow(end.usage, text, model.id, statusWindow),
      text,
      images: bodyImages,
      layout,
      speakerMarkers: format === "chat",
      statusWindow: statusWindowOn,
      speakerRoster: chatRoster(character.cast, character.name, names.user),
      truncated: end.truncated,
      prepaid,
      label: `${character.name} · ${model.name}`,
    });
    settled = reply;
    // 고정 상태창: 이 답변이 쓴 값만 남긴다 (정해 둔 항목만, 합쳐 300자까지). 태그를 빼먹은 답변은 값을 지어내지 않고 화면이 이전 값을 이어 보여 준다.
    const state = readStatusWindow(text, activeStatusWindow(statusWindow));
    const charge = { meta: state ? { ...meta, state } : meta, modelId: model.id, cost: reply.cost, paidCost: reply.paid, appliedMemoryIds };
    if (regenerateTarget) {
      // 생성하는 사이 다른 탭에서 편집한 후보와 표시 형식을 함께 보존한다.
      const target = and(eq(messages.id, regenerateTarget.id), eq(messages.roomId, room.id));
      const [latest] = await tx.select({ content: messages.content, variants: messages.variants, meta: messages.meta })
        .from(messages).where(target).for("update");
      if (!latest) throw new Error("다시 생성할 답변이 삭제됐어요.");
      const previous = latest.variants.length ? latest.variants : [latest.content];
      charge.meta.layouts = appendLayout(latest.meta.layouts, previous.length, layout);
      // 이전 답변에 붙은 장면 이미지는 대화에서만 빼고 앨범에는 남긴다.
      await tx
        .update(messages)
        .set({
          content: text,
          variants: [...previous, text],
          attachments: [],
          ...charge,
          // 재생성 비용도 제작자 정산에 들어가도록 누적한다.
          cost: sql`${messages.cost} + ${reply.cost}`,
          paidCost: sql`${messages.paidCost} + ${reply.paid}`,
        })
        .where(target);
    } else {
      if (format !== "chat") charge.meta.layouts = appendLayout(undefined, 0, layout);
      await tx.insert(messages).values({
        id: assistantId, roomId: room.id, role: "assistant", content: text, variants: [text], ...charge,
        readerSubmit: !room.adminTest && generation.kind === "submit" && end.status === "done" && !reply.receipt.refunded && reply.receipt.freeReply !== "returned" && Boolean(answer.trim()),
      });
    }
    // 웹 출력의 상태·내부 태그는 제외한다. 웹 요금과 앱 공개 판정을 분리한다.
    if (process.env.MOBILE_CONFIG && !character.isAdult && classify(projectedText("assistant", text)) === "allow" &&
        (!body.message || classify(body.message.text) === "allow") && (!body.direction || classify(body.direction) === "allow") &&
        await authorizeRoom(tx, current.id, room.id)) {
      if (body.message && !regenerateTarget) await approveMessage(tx, room.id, body.message.id, body.message.text);
      await approveMessage(tx, room.id, assistantId, text);
    }
    // 비공개 에셋의 감정이 답변에 나오거나 본문 이미지 코드(img:코드)로 등장하면 이 방에서 해금한다.
    // 감정은 캐릭터 본인의 것이라 인물 카드에 분류한 에셋은 감정으로 해금하지 않는다 (본문 이미지 코드로는 해금된다).
    const appeared = displayedReplyAssets(layout, answer, bodyImages,
      showImages ? findEmotionImage(ownImages(character.images), meta.emotion)?.id : undefined,
    );
    const unlockIds = character.images.filter((i) => i.hidden && appeared.has(i.id) && !room.unlockedImages.includes(i.id)).map((i) => i.id);
    const unlock = unlockIds.length ? JSON.stringify(unlockIds) : null;
    await tx
      .update(chatRooms)
      .set({
        lastMessageAt: new Date(),
        modelId: model.id,
        messageCount: sql`(select count(*)::int from ${messages} where ${messages.roomId} = ${room.id})`,
        ...(unlock
          ? {
              // 동시에 해금된 것과 겹치지 않게 아직 없는 ID만 덧붙인다.
              unlockedImages: sql`${chatRooms.unlockedImages} || coalesce((select jsonb_agg(v) from jsonb_array_elements(${unlock}::jsonb) as t(v) where not ${chatRooms.unlockedImages} @> jsonb_build_array(v)), '[]'::jsonb)`,
            }
          : {}),
      })
      .where(and(eq(chatRooms.id, room.id), eq(chatRooms.userId, current.id)));
    // 홈·랭킹의 대화 수에는 다른 이용자의 대화만 센다 (제작자 본인·운영 계정 제외)
    if (!room.adminTest && body.message && countsTowardChatStats(current, character.creatorId)) {
      await tx
        .update(characters)
        .set({ chatCount: sql`${characters.chatCount} + 1` })
        .where(eq(characters.id, character.id));
    }
    return reply.receipt;
  };

  const { stream, done } = runGeneration({
    generation,
    userMessageId: body.message?.id,
    call: {
      model: languageModel(model.id),
      instructions: system,
      messages: withFormatReminder(room.storyMode ? turns : withSpeakerFormat(turns, model.id), showImages ? character.images : [], {
        photos: sceneImages,
        inlineImages,
        context,
        placement: contextPlacement(model.id),
        replyChars,
        shortReply: format !== "chat" || output.multiplier < 1,
        replyFormat: format,
        characterPrompt: character.systemPrompt,
        statusWindow,
        cast: character.cast,
        speakerMarkers: format === "chat" && !room.storyMode,
        protectPlayerTurn: format === "chat" && !room.impersonation,
        dialogueMultiplier: format === "chat" ? output.multiplier : undefined,
      }),
      // 턴 문맥을 따로 보내는 모델은 서버가 만든 system 메시지가 들어간다. 저장된 메시지는 user·assistant로만 들어간다.
      allowSystemInMessages: true,
      temperature: 0.9,
      maxOutputTokens: replyMaxTokens({ model, multiplier: output.multiplier, thinking, reserve: statusWindowReserveTokens(model.id, statusWindow) }),
      providerOptions: veniceOptions({ thinking, model, cacheKey: roomCacheKey(room.id) }),
    },
    head: [
      ...(firstChat ? [{ type: "data-firstChat" as const, data: true as const, transient: true }] : []),
      ...(attendance ? [{ type: "data-attendance" as const, data: attendanceNotice(attendance), transient: true }] : []),
      {
        type: "data-points",
        data: {
          balance: charge.balance,
          cost: price.total,
          extraMax: 0,
          outputMultiplier: output.multiplier,
          thinkingEffort: output.thinking,
          modelId: model.id,
          appliedMemories: appliedMemoryIds.length,
          lorebookApplied,
        },
        transient: true,
      },
    ],
    save: persist,
    charge,
  });

  // 응답이 끝난 뒤: 원가 기록, 장기 기억 갱신, 배지 확인, 자동 충전
  after(async () => {
    await touchActivity(current.id).catch((err) => console.error("[chat:activity]", err));
    const outcome = await done;
    // 저장했으면 잘린 답변 환불까지 반영한 차감액이다.
    const charged = outcome.saved ? settled : null;
    // 모델 오류·중단은 사용량을 받지 못한다 (모델 오류는 청구되지 않은 것으로 본다).
    await recordUsage({
      ...usageTag,
      ...(outcome.event ? textUsage(outcome.event) : {}),
      ...(outcome.error !== undefined ? { billed: false } : {}),
      chargedDrips: charged?.cost ?? 0,
      paidDrips: charged?.paid ?? 0,
      ok: outcome.saved,
      note: outcome.error !== undefined ? failureNote(outcome.error) : outcome.note,
    });
    if (!outcome.saved) return;
    try {
      const [fresh] = await db.select().from(chatRooms).where(eq(chatRooms.id, room.id));
      // 답변의 화자 표시를 이름으로 바꿔 요약한다 (누가 한 말인지 남게).
      const memoryNames = { ...names, cast: character.cast };
      if (fresh) await refreshMemoryBook(fresh, memoryNames);
      if (memoryChunks > 0) await buildMemoryChunks(room.id, memoryNames);
    } catch (err) {
      console.error("[chat] memory update failed", err);
    }
    if (!room.adminTest && body.message) await checkBadges(current.id, "chat");
    if (attendance) await checkBadges(current.id, "checkin");
    if ((!process.env.MOBILE_CONFIG || process.env.NODE_ENV === "production") && charged && charged.cost > 0) await maybeAutoRecharge(current, charged.receipt.balance);
  });

  return createUIMessageStreamResponse({ stream });
}
