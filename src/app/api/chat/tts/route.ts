import { consentError, trialConsent } from "@/lib/mobile/auth/trial";
import { VOICE_CHOICES } from "@/lib/voices";
import { saveSpeech, speechQuote, SpeechConflict } from "@/lib/chat/speech";
import { voiceOptions } from "@/lib/chat/voice-options";
import { and, eq } from "drizzle-orm";
import { selectedLayout } from "@/lib/reply-layout";
import { z } from "zod";
import { db } from "@/db";
import { messages } from "@/db/schema";
import { isMockMode } from "@/lib/ai/provider";
import { VeniceMediaError } from "@/lib/ai/venice-media";
import { chatRoster } from "@/lib/cast-format";
import { speechInput } from "@/lib/chat/audio-files";
import { resolvePersona } from "@/lib/chat/context";
import { chatBlock } from "@/lib/chat/access";
import { POINT_NAME } from "@/lib/config";
import { InsufficientPointsError } from "@/lib/points";
import { getCharacter } from "@/lib/queries/characters";
import { getRoomForUser } from "@/lib/queries/chats";
import { rateLimit } from "@/lib/rate-limit";
import { getCurrentUser } from "@/lib/session";
import { getSetting } from "@/lib/settings";
import { activeStatusWindow } from "@/lib/status-window";

export const maxDuration = 60;

const bodySchema = z.object({
  roomId: z.string().uuid(),
  confirm: z.object({ id: z.enum(VOICE_CHOICES), hash: z.string().regex(/^[a-f0-9]{16}$/), cost: z.number().int().nonnegative() }).optional(),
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

  if (selectedLayout(msg.meta.layouts).format !== "chat") return errorResponse(400, "문서·게시판·메신저는 음성으로 읽지 않아요");

  const statusWindow = Boolean(activeStatusWindow(character.chatSettings?.statusWindow));
  const persona = msg.content.includes("@") ? (await resolvePersona(room)).name : "";
  const text = speechInput(msg.content, chatRoster(character.cast, character.name, persona), statusWindow);
  if (!text) return errorResponse(400, "읽을 대사가 없어요");

  const [ttsModel, female, male] = await Promise.all([getSetting("ttsModel"), getSetting("ttsVoiceFemale"), getSetting("ttsVoiceMale")]);
  const voice = character.voice?.voice
    ? { model: character.voice.model || ttsModel, voice: character.voice.voice }
    : { model: ttsModel, voice: isFemale(character.details.gender) ? female : male };
  const options = await voiceOptions(voice, ttsModel, male, female);
  const { confirm } = parsed.data;
  if (!confirm) {
    const choices = options.map(({ id, label, sample, voice }) => {
      const { hash, cost } = speechQuote(msg.audio, { ...voice, input: text });
      return { id, label, sample, hash, cost };
    });
    return Response.json({ choices, length: text.length });
  }
  const picked = options.find(v => v.id === confirm.id);
  if (!picked) return errorResponse(409, "목소리 목록이 바뀌었어요. 다시 선택해 주세요.");
  const speech = { ...picked.voice, input: text };
  const quote = speechQuote(msg.audio, speech);
  if (confirm.hash !== quote.hash || (quote.cost > 0 && confirm.cost !== quote.cost)) {
    return errorResponse(409, "대사나 차감액이 바뀌었어요. 듣기를 다시 열어 주세요.");
  }
  if (quote.url) return Response.json({ url: quote.url, cost: 0, cached: true });
  if (process.env.MOBILE_CONFIG && (!(await trialConsent(current.id, "voice")))) return consentError();
  if (isMockMode()) return errorResponse(503, "모의 모드에서는 새 음성을 만들 수 없어요.", "MOCK_MODE");
  if (!(await rateLimit(`tts:${current.id}`, 10, 60))) {
    return errorResponse(429, "음성 요청이 너무 많아요. 잠시 후 다시 시도해 주세요.", "RATE_LIMIT");
  }
  try {
    return Response.json(await saveSpeech({
      userId: current.id, characterId: character.id, name: character.name, bonusOnly: character.nonCommercial, msg, speech,
    }));
  } catch (err) {
    if (err instanceof SpeechConflict) return errorResponse(409, err.message);
    if (err instanceof InsufficientPointsError) {
      return errorResponse(
        402,
        character.nonCommercial
          ? `이 캐릭터는 보너스 ${POINT_NAME}으로만 이용할 수 있어요. (필요 ${err.required}, 보너스 ${err.balance})`
          : `${POINT_NAME}이 부족해요. (필요 ${err.required}, 보유 ${err.balance})`,
        character.nonCommercial ? "BONUS_ONLY" : "INSUFFICIENT_POINTS",
      );
    }
    const message = err instanceof VeniceMediaError ? err.message : "음성을 만들지 못했어요. 잠시 후 다시 시도해 주세요.";
    return errorResponse(502, message, "TTS_FAILED");
  }
}
