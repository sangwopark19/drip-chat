import { createHash } from "node:crypto";
import type { Message, MessageAudioFile } from "@/db/schema";

export function audioFiles(audio: Message["audio"]): MessageAudioFile[] {
  if (!audio) return [];
  const { others, ...latest } = audio;
  return [latest, ...(others ?? [])];
}

/** 재생성 후보 중 어느 본문과 연결된 파일인지 구분한다. 요금·재생 여부는 따로 대사 해시로 판정한다. */
export function sourceHash(content: string) {
  return createHash("sha256").update(content).digest("hex").slice(0, 16);
}

export function audioAfterEdit(audio: Message["audio"], variants: string[]) {
  const remaining = new Set(variants.map(sourceHash));
  const kept: MessageAudioFile[] = [];
  const dropped: string[] = [];
  for (const file of audioFiles(audio)) {
    if (file.source && remaining.has(file.source)) kept.push(file);
    else dropped.push(file.url);
  }
  const [latest, ...others] = kept;
  return { audio: latest ? { ...latest, others } : null, dropped };
}
