import { and, desc, eq } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import { messages, type MessageAttachment } from "@/db/schema";
import { parseAssistantText } from "@/lib/chat-format";
import { chatBlock } from "@/lib/chat/access";
import { SCENE_IMAGE_ASPECT } from "@/lib/chat/options";
import { resolveSceneImageModel } from "@/lib/chat/scene-image";
import { AUTO_IMAGE_DISCOUNT } from "@/lib/config";
import { generateImages, ImageGenerationError, suggestImagePrompt } from "@/lib/images";
import { getCharacter } from "@/lib/queries/characters";
import { getRoomForUser } from "@/lib/queries/chats";
import { rateLimit } from "@/lib/rate-limit";
import { canSeeAdult, getCurrentUser } from "@/lib/session";

export const maxDuration = 120;

const bodySchema = z.object({
  roomId: z.string().uuid(),
  messageId: z.string().regex(/^[\w-]{1,64}$/),
  /** 자동 생성 요청 (방의 최신 답변이고 자동 생성이 켜져 있을 때만 할인) */
  auto: z.boolean().optional(),
});

const errorResponse = (status: number, error: string, code?: string) => Response.json({ error, code }, { status });

/**
 * 캐릭터 답변 장면 이미지 생성. 메시지당 1장이며, 다시 만들면 대화에서는 교체되고 이전 이미지는 앨범에 남는다.
 */
export async function POST(req: Request) {
  const current = await getCurrentUser();
  if (!current) return errorResponse(401, "로그인이 필요합니다", "UNAUTHORIZED");
  const parsed = bodySchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return errorResponse(400, "잘못된 요청입니다");

  const room = await getRoomForUser(parsed.data.roomId, current.id);
  if (!room) return errorResponse(404, "대화방을 찾을 수 없습니다");
  const character = await getCharacter(room.characterId);
  if (!character) return errorResponse(403, "대화할 수 없는 캐릭터입니다", "CHAT_DISABLED");
  const block = chatBlock(character, current);
  if (block) return errorResponse(403, block.message, block.code === "suspended" ? "SUSPENDED" : "CHAT_DISABLED");
  if (!(await rateLimit(`chat-image:${current.id}`, 6, 60))) {
    return errorResponse(429, "이미지 요청이 너무 많아요. 잠시 후 다시 시도해 주세요.", "RATE_LIMIT");
  }

  const [msg] = await db
    .select()
    .from(messages)
    .where(and(eq(messages.id, parsed.data.messageId), eq(messages.roomId, room.id)));
  if (!msg || msg.role !== "assistant") return errorResponse(404, "메시지를 찾을 수 없습니다");

  // 자동 생성 할인: 방의 최신 답변이고, 자동 생성이 켜져 있고, 아직 이미지가 없을 때만
  let discount = 0;
  if (parsed.data.auto) {
    if (!room.autoImage || !room.imagesEnabled) return errorResponse(400, "이미지 자동 생성이 꺼져 있어요", "AUTO_OFF");
    if (msg.attachments.length) return Response.json({ skipped: true });
    const [latest] = await db
      .select({ id: messages.id })
      .from(messages)
      .where(and(eq(messages.roomId, room.id), eq(messages.role, "assistant")))
      .orderBy(desc(messages.createdAt), desc(messages.id))
      .limit(1);
    if (latest?.id !== msg.id) return errorResponse(400, "자동 생성은 가장 최근 답변에만 적용돼요", "NOT_LATEST");
    discount = AUTO_IMAGE_DISCOUNT;
  }

  const allowAdult = canSeeAdult(current) && character.isAdult;
  const model = await resolveSceneImageModel(allowAdult);
  if (!model) return errorResponse(503, "지금은 장면 이미지를 만들 수 없어요", "NO_MODEL");
  try {
    const scene = parseAssistantText(msg.content).body;
    const prompt = await suggestImagePrompt({
      name: character.name,
      description: character.description,
      details: character.details,
      scene,
      gender: character.details.gender,
    });
    const result = await generateImages({
      userId: current.id,
      modelId: model.id,
      prompt,
      aspectRatio: SCENE_IMAGE_ASPECT,
      count: 1,
      // 대화 장면은 실존 인물로 오해할 수 있는 실사 대신 일러스트로 만든다.
      style: "illustration",
      characterId: character.id,
      roomId: room.id,
      messageId: msg.id,
      allowAdult,
      bonusOnly: character.nonCommercial,
      discount,
      description: `장면 이미지${discount ? "(자동)" : ""} · ${character.name}`,
    });
    const image = result.images[0];
    const attachment: MessageAttachment = { type: "image", url: image.url, prompt, generationId: image.id };
    await db.update(messages).set({ attachments: [attachment] }).where(eq(messages.id, msg.id));
    return Response.json({ attachment, balance: result.balance, cost: result.unitCost });
  } catch (err) {
    if (err instanceof ImageGenerationError) {
      const code = err.code === "INSUFFICIENT_POINTS" && character.nonCommercial ? "BONUS_ONLY" : err.code;
      return errorResponse(err.status, err.message, code);
    }
    console.error("[chat-image]", err);
    return errorResponse(502, "이미지를 만들지 못했어요. 잠시 후 다시 시도해 주세요.", "GENERATION_FAILED");
  }
}
