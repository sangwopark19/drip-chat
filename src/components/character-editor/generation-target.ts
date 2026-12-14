import type { CharacterDraft } from "@/lib/validation/character";
import type { GenerateKind } from "./ai-generate-button";

/** 생성 도중 직접 쓴 값이나 불러온 다른 초안을 뒤늦은 응답으로 덮지 않는다. */
export function generationTargetUnchanged(before: CharacterDraft, current: CharacterDraft, kind: GenerateKind, scenarioIndex?: number) {
  switch (kind) {
    case "profile":
      return before.name === current.name && before.description === current.description && before.introFormat === current.introFormat;
    case "details":
      return before.details === current.details;
    case "systemPrompt":
      return before.systemPrompt === current.systemPrompt;
    case "scenario": {
      const source = before.scenarios[scenarioIndex ?? 0];
      const target = source && current.scenarios.find(s => s.id === source.id);
      return !!target && source.situation === target.situation && source.firstMessage === target.firstMessage
        && source.firstSpeakerId === target.firstSpeakerId && source.castIds === target.castIds;
    }
  }
}
