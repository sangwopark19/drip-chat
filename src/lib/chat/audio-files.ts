import { createHash } from "node:crypto";
import type { Message, MessageAudioFile } from "@/db/schema";
import { stripSpeakerMarkers, type SpeakerRoster } from "@/lib/cast-format";
import { extractDialogue, parseAssistantText } from "@/lib/chat-format";

export function audioFiles(audio: Message["audio"]): MessageAudioFile[] {
  if (!audio) return [];
  const { others, ...latest } = audio;
  return [latest, ...(others ?? [])];
}

/** 견적과 편집 모두 실제로 합성하는 부분만 비교한다. */
export function speechInput(content: string, speakers?: SpeakerRoster, statusWindow = false) {
  const body = parseAssistantText(content, { statusWindow }).body;
  return extractDialogue(stripSpeakerMarkers(body, speakers)).slice(0, 4000);
}

export function sourceHash(content: string) {
  return createHash("sha256").update(content).digest("hex").slice(0, 16);
}

export function audioAfterEdit(audio: Message["audio"], variants: string[], speakers?: SpeakerRoster, statusWindow = false) {
  const remaining = new Set(variants.map(text => sourceHash(speechInput(text, speakers, statusWindow))));
  const kept: MessageAudioFile[] = [];
  const dropped: string[] = [];
  for (const file of audioFiles(audio)) {
    // 구버전 캐시는 원문 식별자가 없다. 메시지가 남아 있으면 보관하되 재생은 대사·모델·목소리 해시를 다시 확인한다.
    if (file.source ? remaining.has(file.source) : variants.length > 0) kept.push(file);
    else dropped.push(file.url);
  }
  const [latest, ...others] = kept;
  return { audio: latest ? { ...latest, others } : null, dropped };
}
