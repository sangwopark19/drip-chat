import { type VoiceChoice, VOICE_PREVIEW_TEXT } from "@/lib/voices";
import { storage } from "@/lib/storage";
import { speechHash } from "./speech";

type Voice = { model: string; voice: string };

export function sampleKey(voice: Voice) {
  return `voice-samples/${speechHash({ ...voice, input: VOICE_PREVIEW_TEXT })}.mp3`;
}

/** 한국어 예문 검수를 거쳐 등록한 모델·목소리 조합만 비교할 수 있다. 설정이 바뀌면 이전 예문을 쓰지 않는다. */
export async function voiceOptions(original: Voice, model: string, male: string, female: string) {
  const samples = new Set(await storage().list("voice-samples/").catch(() => []));
  const result: { id: VoiceChoice; label: string; voice: Voice; sample?: string }[] = [];
  function option(id: VoiceChoice, label: string, voice: Voice) {
    const key = sampleKey(voice);
    const sample = samples.has(key) ? storage().url(key) : undefined;
    if (id === "default" || sample) result.push({ id, label, voice, sample });
  }
  option("default", "작품 기본", original);
  option("a", "음성 A", { model, voice: male });
  if (female !== male) option("b", "음성 B", { model, voice: female });
  return result;
}
