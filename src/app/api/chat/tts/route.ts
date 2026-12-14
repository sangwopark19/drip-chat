import { createHash } from "node:crypto";
import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import { messages } from "@/db/schema";
import { isMockMode } from "@/lib/ai/provider";
import { failureNote, recordUsage } from "@/lib/ai/usage";
import { synthesizeSpeech, VeniceMediaError } from "@/lib/ai/venice-media";
import { chatRoster, stripSpeakerMarkers } from "@/lib/cast-format";
import { extractDialogue, parseAssistantText } from "@/lib/chat-format";
import { resolvePersona } from "@/lib/chat/context";
import { chatBlock } from "@/lib/chat/access";
import { POINT_NAME, TTS_COST_PER_100 } from "@/lib/config";
import { InsufficientPointsError, refundPoints, spendPoints } from "@/lib/points";
import { getCharacter } from "@/lib/queries/characters";
import { getRoomForUser } from "@/lib/queries/chats";
import { rateLimit } from "@/lib/rate-limit";
import { getCurrentUser } from "@/lib/session";
import { getSetting } from "@/lib/settings";
import { activeStatusWindow } from "@/lib/status-window";
import { storage } from "@/lib/storage";

export const maxDuration = 60;

const bodySchema = z.object({
  roomId: z.string().uuid(),
  messageId: z.string().regex(/^[\w-]{1,64}$/),
});

const errorResponse = (status: number, error: string, code?: string) => Response.json({ error, code }, { status });

/** 성별 정보로 기본 보이스를 고른다. */
function isFemale(gender?: string) {
  const g = (gender ?? "").toLowerCase();
  return g.includes("여") || g.includes("female") || g.includes("woman");
}

/**
 * 캐릭터 답변 음성 듣기.
 * 큰따옴표 안 대사만 읽고, 같은 내용·보이스로 만든 음성은 저장해 두었다가 무료로 다시 들려준다.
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

  const [msg] = await db
    .select()
    .from(messages)
    .where(and(eq(messages.id, parsed.data.messageId), eq(messages.roomId, room.id)));
  if (!msg || msg.role !== "assistant") return errorResponse(404, "메시지를 찾을 수 없습니다");

  const statusWindow = Boolean(activeStatusWindow(character.chatSettings?.statusWindow));
  const body = parseAssistantText(msg.content, { statusWindow }).body;
  const persona = body.includes("@") ? (await resolvePersona(room, current.name)).name : "";
  const text = extractDialogue(stripSpeakerMarkers(body, chatRoster(character.cast, character.name, persona))).slice(0, 4000);
  if (!text) return errorResponse(400, "읽을 대사가 없어요");

  const [ttsModel, female, male] = await Promise.all([getSetting("ttsModel"), getSetting("ttsVoiceFemale"), getSetting("ttsVoiceMale")]);
  const voice = character.voice?.voice
    ? { model: character.voice.model || ttsModel, voice: character.voice.voice }
    : { model: ttsModel, voice: isFemale(character.details.gender) ? female : male };
  const hash = createHash("sha256").update(`${voice.model}\n${voice.voice}\n${text}`).digest("hex").slice(0, 16);

  // 같은 내용이면 저장해 둔 음성을 무료로 쓴다.
  if (msg.audio?.hash === hash && msg.audio.url) {
    return Response.json({ url: msg.audio.url, cost: 0, cached: true });
  }
  if (isMockMode()) {
    return errorResponse(503, "음성 듣기는 AI 서버 키(VENICE_API_KEY)를 설정해야 쓸 수 있어요", "MOCK_MODE");
  }
  if (!(await rateLimit(`tts:${current.id}`, 10, 60))) {
    return errorResponse(429, "음성 요청이 너무 많아요. 잠시 후 다시 시도해 주세요.", "RATE_LIMIT");
  }

  const cost = Math.ceil(text.length / 100) * TTS_COST_PER_100;
  let spent;
  try {
    spent = await spendPoints(current.id, cost, "tts", `음성 듣기 · ${character.name}`, { bonusOnly: character.nonCommercial });
  } catch (err) {
    if (err instanceof InsufficientPointsError) {
      return errorResponse(
        402,
        character.nonCommercial
          ? `이 캐릭터는 보너스 ${POINT_NAME}으로만 이용할 수 있어요. (필요 ${err.required}, 보너스 ${err.balance})`
          : `${POINT_NAME}이 부족해요. (필요 ${err.required}, 보유 ${err.balance})`,
        character.nonCommercial ? "BONUS_ONLY" : "INSUFFICIENT_POINTS",
      );
    }
    throw err;
  }

  const usage = { kind: "tts", userId: current.id, roomId: room.id, characterId: character.id, messageId: msg.id, modelId: voice.model, units: text.length } as const;
  let synthesized = false;
  try {
    const audio = await synthesizeSpeech({ model: voice.model, voice: voice.voice, input: text });
    synthesized = true;
    const { url } = await storage().put(`tts/${room.id}/${msg.id}-${hash}.mp3`, audio.bytes, audio.contentType || "audio/mpeg");
    await db
      .update(messages)
      .set({ audio: { url, hash } })
      .where(eq(messages.id, msg.id));
    await recordUsage({ ...usage, chargedDrips: cost, paidDrips: spent.paid });
    return Response.json({ url, cost, cached: false, balance: spent.balance });
  } catch (err) {
    console.error("[tts]", err);
    // 합성까지 됐으면 Venice는 청구했다 (저장 실패).
    await recordUsage({ ...usage, ok: false, billed: synthesized, note: synthesized ? "save_failed" : failureNote(err) });
    await refundPoints(current.id, spent, `음성 듣기 실패 환불 · ${character.name}`);
    const message = err instanceof VeniceMediaError ? err.message : "음성을 만들지 못했어요. 잠시 후 다시 시도해 주세요.";
    return errorResponse(502, message, "TTS_FAILED");
  }
}
