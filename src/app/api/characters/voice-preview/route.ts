import { z } from "zod";
import { isMockMode } from "@/lib/ai/provider";
import { failureNote, recordUsage } from "@/lib/ai/usage";
import { synthesizeSpeech, VeniceMediaError } from "@/lib/ai/venice-media";
import { rateLimit } from "@/lib/rate-limit";
import { getCurrentUser } from "@/lib/session";
import { isValidVoice, VOICE_PREVIEW_DAILY_LIMIT, VOICE_PREVIEW_TEXT } from "@/lib/voices";

/*
 * 캐릭터 제작 화면의 음성 미리 듣기. 짧은 고정 문장만 읽고 드립은 차감하지 않는다.
 * 비용 보호를 위해 사용자당 하루 VOICE_PREVIEW_DAILY_LIMIT회로 제한한다.
 */

const requestSchema = z.object({ model: z.string().max(64), voice: z.string().max(64) });

const error = (message: string, status = 400, code?: string) => Response.json({ error: message, code }, { status });

export async function POST(req: Request) {
  const current = await getCurrentUser();
  if (!current) return error("로그인이 필요합니다", 401);
  let json: unknown;
  try {
    json = await req.json();
  } catch {
    return error("잘못된 요청입니다");
  }
  const parsed = requestSchema.safeParse(json);
  if (!parsed.success || !isValidVoice(parsed.data.model, parsed.data.voice)) return error("선택할 수 없는 음성이에요");

  if (isMockMode()) {
    return error("모의 모드에서는 미리 듣기를 쓸 수 없어요. VENICE_API_KEY를 설정하면 들을 수 있어요", 503, "MOCK");
  }
  if (!(await rateLimit(`voice-preview:${current.id}`, VOICE_PREVIEW_DAILY_LIMIT, 86_400))) {
    return error(`미리 듣기는 하루 ${VOICE_PREVIEW_DAILY_LIMIT}번까지 할 수 있어요`, 429, "DAILY_LIMIT");
  }

  const usage = { kind: "preview", userId: current.id, modelId: parsed.data.model, units: VOICE_PREVIEW_TEXT.length } as const;
  try {
    const audio = await synthesizeSpeech({ model: parsed.data.model, voice: parsed.data.voice, input: VOICE_PREVIEW_TEXT });
    await recordUsage(usage);
    return new Response(new Uint8Array(audio.bytes), {
      headers: { "content-type": audio.contentType, "cache-control": "private, no-store" },
    });
  } catch (err) {
    await recordUsage({ ...usage, ok: false, billed: false, note: failureNote(err) });
    if (err instanceof VeniceMediaError) return error(err.message, err.status >= 500 ? 502 : err.status);
    console.error("[characters/voice-preview]", err);
    return error("음성을 만들지 못했어요. 잠시 후 다시 시도해 주세요", 502);
  }
}
