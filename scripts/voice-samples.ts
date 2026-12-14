/**
 * 한국어 검수용 공통 예문 준비. 인수는 실제 ttsModel과 보이스 이름들이다.
 * 기본 동작은 경로 확인뿐이다. --generate를 붙이면 보이스당 유료 합성 1회를 요청해 로컬에만 저장한다.
 */
import { existsSync } from "node:fs";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { synthesizeSpeech } from "@/lib/ai/venice-media";
import { sampleKey } from "@/lib/chat/voice-options";
import { VOICE_PREVIEW_TEXT } from "@/lib/voices";

async function main() {
  const args = process.argv.slice(2);
  const [model, ...voices] = args.filter(a => a !== "--generate");
  if (!model || !voices.length) throw new Error("음성 모델과 보이스 이름을 입력해 주세요.");
  console.log(VOICE_PREVIEW_TEXT);
  for (const voice of new Set(voices)) {
    const key = sampleKey({ model, voice });
    console.log(voice, key);
    const file = join(".data", key);
    if (!args.includes("--generate") || existsSync(file)) continue;
    await mkdir(".data/voice-samples", { recursive: true });
    const { bytes } = await synthesizeSpeech({ model, voice, input: VOICE_PREVIEW_TEXT });
    if (!bytes.byteLength) throw new Error("예문 음성이 비어 있어요.");
    await writeFile(file, bytes, { flag: "wx" });
  }
}

main().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
