import { consentError, trialConsent } from "@/lib/mobile/auth/trial";
import { and, desc, eq } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import { messages, type MessageAttachment } from "@/db/schema";
import { castNamedText } from "@/lib/cast-format";
import { parseAssistantText } from "@/lib/chat-format";
import { plainText } from "@/lib/chat-markdown";
import { resolvePersona } from "@/lib/chat/context";
import { chatBlock } from "@/lib/chat/access";
import { claimReplyImage } from "@/lib/chat/generation";
import { GENERATION_ID_PATTERN } from "@/lib/chat/generation-types";
import { SCENE_IMAGE_ASPECT } from "@/lib/chat/options";
import { autoImageCost } from "@/lib/chat/pricing";
import { claimFreeSceneImage } from "@/lib/club";
import { recordRoomEvent } from "@/lib/chat/room-events";
import { loadReferenceImage, pickReferenceImage, referenceEditCost, resolveSceneImage, sceneEditModels } from "@/lib/chat/scene-image";
import { generateImages, ImageGenerationError, suggestImagePrompt, tagPromptModel } from "@/lib/images";
import { getCharacter } from "@/lib/queries/characters";
import { getRoomForUser } from "@/lib/queries/chats";
import { rateLimit } from "@/lib/rate-limit";
import { canSeeAdult, getCurrentUser } from "@/lib/session";
import { activeStatusWindow } from "@/lib/status-window";

// 참조 편집 → 대체 편집 모델 → 텍스트 생성까지 이어질 수 있어 넉넉히 둔다.
export const maxDuration = 300;

const bodySchema = z.object({
  roomId: z.string().uuid(),
  messageId: z.string().regex(/^[\w-]{1,64}$/),
  /** 자동 생성 요청 (방의 최신 답변이고 자동 생성이 켜져 있을 때만 할인) */
  auto: z.boolean().optional(),
  /** 답변이 끝나 화면이 스스로 요청할 때(자동 생성·이미지 토글·본문 이미지 자리) 그 답변의 생성 ID.
   * 같은 답변을 여러 화면이 보고 있어도 한 번만 만든다. */
  generationId: z.string().regex(GENERATION_ID_PATTERN).optional(),
});

const errorResponse = (status: number, error: string, code?: string) => Response.json({ error, code }, { status });

/**
 * 캐릭터 답변 장면 이미지 생성. 메시지당 1장이며, 다시 만들면 대화에서는 교체되고 이전 이미지는 앨범에 남는다.
 * 캐릭터 등록 그림이 있으면 그 그림을 참조로 편집해 같은 인물로 그린다 (검열되면 대체 편집 모델, 실패하면 텍스트만으로).
 */
export async function POST(req: Request) {
  const current = await getCurrentUser();
  if (!current) return errorResponse(401, "로그인이 필요합니다", "UNAUTHORIZED");
  if (process.env.MOBILE_CONFIG && (!(await trialConsent(current.id, "chat_memory")) || !(await trialConsent(current.id, "image")))) return consentError();
  const parsed = bodySchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return errorResponse(400, "잘못된 요청입니다");

  const room = await getRoomForUser(parsed.data.roomId, current.id);
  if (!room) return errorResponse(404, "대화방을 찾을 수 없습니다");
  const character = await getCharacter(room.characterId);
  if (!character) return errorResponse(403, "대화할 수 없는 캐릭터입니다", "CHAT_DISABLED");
  const block = chatBlock(character, current);
  if (block) return errorResponse(403, block.message, block.code === "suspended" ? "SUSPENDED" : "CHAT_DISABLED");
  // 2차 창작은 보너스 드립으로만 이용하고 이미지는 충전 드립으로만 만들므로 장면 이미지를 만들 수 없다.
  if (character.nonCommercial) return errorResponse(403, "2차 창작 캐릭터는 장면 이미지를 만들 수 없어요", "NON_COMMERCIAL");
  if (!(await rateLimit(`chat-image:${current.id}`, 6, 60))) {
    return errorResponse(429, "이미지 요청이 너무 많아요. 잠시 후 다시 시도해 주세요.", "RATE_LIMIT");
  }

  const [msg] = await db
    .select()
    .from(messages)
    .where(and(eq(messages.id, parsed.data.messageId), eq(messages.roomId, room.id)));
  if (!msg || msg.role !== "assistant") return errorResponse(404, "메시지를 찾을 수 없습니다");

  // 자동 생성 할인: 방의 최신 답변이고, 자동 생성이 켜져 있고, 아직 이미지가 없을 때만
  const auto = Boolean(parsed.data.auto);
  if (auto) {
    if (!room.autoImage || !room.imagesEnabled) return errorResponse(400, "이미지 자동 생성이 꺼져 있어요", "AUTO_OFF");
    if (msg.attachments.length) return Response.json({ skipped: true });
    const [latest] = await db
      .select({ id: messages.id })
      .from(messages)
      .where(and(eq(messages.roomId, room.id), eq(messages.role, "assistant")))
      .orderBy(desc(messages.createdAt), desc(messages.id))
      .limit(1);
    if (latest?.id !== msg.id) return errorResponse(400, "자동 생성은 가장 최근 답변에만 적용돼요", "NOT_LATEST");
  }

  const allowAdult = canSeeAdult(current) && character.isAdult;
  const { model, explicit } = await resolveSceneImage(character, allowAdult);
  if (!model) return errorResponse(503, "지금은 장면 이미지를 만들 수 없어요", "NO_MODEL");
  // 다른 화면(탭·기기)이 이미 이 답변의 이미지를 요청했으면 만들지 않는다.
  if (parsed.data.generationId && !(await claimReplyImage(room.id, parsed.data.generationId, msg.id))) {
    return Response.json({ skipped: true });
  }
  try {
    const { meta, body: scene, image: inline } = parseAssistantText(msg.content, {
      statusWindow: Boolean(activeStatusWindow(character.chatSettings?.statusWindow)),
    });
    // 성인 장면은 참조 편집 모델(노출을 검열한다)을 거치지 않고 성인 장면 모델로 바로 그린다.
    const editModels = explicit ? [] : await sceneEditModels();
    const reference = editModels.length ? pickReferenceImage(character.images, meta.emotion) : null;
    const persona = scene.includes("@") ? (await resolvePersona(room)).name : "";
    const [prompt, referenceBytes] = await Promise.all([
      suggestImagePrompt({
        name: character.name,
        description: character.aiSummary ?? character.description,
        details: character.details,
        // 본문 이미지 코드·표 기호는 그림 묘사에 필요 없다.
        // 대사 앞 화자 표시는 `이름: ` 으로 바꿔 누가 말하는 장면인지 남긴다.
        scene: plainText(castNamedText(scene, character.cast, character.name, persona)),
        photo: meta.photo,
        gender: character.details.gender,
        explicit,
        moment: inline?.scene,
        // 참조 편집 모델은 문장 프롬프트를 받으므로 참조 없이 그릴 때만 태그로 쓴다.
        tags: !reference && Boolean(tagPromptModel(model.id)),
        usage: { userId: current.id, roomId: room.id, characterId: character.id, messageId: msg.id },
      }),
      reference ? loadReferenceImage(reference.url, new URL(req.url).origin) : null,
    ]);
    // 참조 그림을 실제로 읽었을 때만 참조 편집 가격을 받는다 (못 읽으면 텍스트로 그리고 모델 가격).
    const editCost = referenceBytes ? await referenceEditCost(character, explicit) : null;
    const price = editCost ?? model.cost;
    // 아른 클럽 자작 이상은 매달 정한 장수만큼 장면 이미지를 무료로 받는다(lib/club.ts). 만들지 못하면 그 장수를 돌려준다.
    const free = await claimFreeSceneImage(current.id, current.clubTier);
    const result = await generateImages({
      userId: current.id,
      modelId: model.id,
      prompt,
      aspectRatio: SCENE_IMAGE_ASPECT,
      count: 1,
      // 대화 장면은 실존 인물로 오해할 수 있는 실사 대신 일러스트(성인 장면은 애니메이션)로 만든다.
      style: explicit ? "anime" : "illustration",
      characterId: character.id,
      roomId: room.id,
      messageId: msg.id,
      allowAdult,
      explicit,
      cost: free ? 0 : auto ? autoImageCost(price) : price,
      description: `장면 이미지${auto ? "(자동)" : ""}${free ? "(아른 클럽 무료)" : ""} · ${character.name}`,
      reference: referenceBytes ? { image: referenceBytes, models: editModels } : undefined,
    }).catch(async (err: unknown) => {
      await free?.release();
      throw err;
    });
    const image = result.images[0];
    const attachment: MessageAttachment = { type: "image", url: image.url, prompt, generationId: image.id };
    await db.transaction(async (tx) => {
      await tx.update(messages).set({ attachments: [attachment] }).where(eq(messages.id, msg.id));
      await recordRoomEvent(tx, room.id, { type: "message_image", messageId: msg.id });
    });
    return Response.json({ attachment, balance: result.balance, cost: result.unitCost });
  } catch (err) {
    if (err instanceof ImageGenerationError) return errorResponse(err.status, err.message, err.code);
    console.error("[chat-image]", err);
    return errorResponse(502, "이미지를 만들지 못했어요. 잠시 후 다시 시도해 주세요.", "GENERATION_FAILED");
  }
}
