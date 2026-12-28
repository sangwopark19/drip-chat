import type { DraftProblem, EditorTab } from "@/lib/validation/character";

export const AI_TRANSFER_LIMIT = 12_000;
export const AI_IDEA_LIMIT = 600;

export const CREATION_LABELS = {
  character: "캐릭터챗 만들기",
  game: "채팅 게임 만들기",
  transfer: "타 플랫폼 작품 이식하기",
} as const;
export type CreationType = keyof typeof CREATION_LABELS;

export function creationType(value: unknown): CreationType | undefined {
  return value === "character" || value === "game" || value === "transfer" ? value : undefined;
}

export function creationHref(type: CreationType) {
  return `/character/new?type=${type}`;
}

/** 오래된 진입 링크와 특정 탭으로 연결된 편집 링크는 그대로 상세 화면으로 연다. */
export function creationView(type: CreationType | undefined, mode: unknown, tab?: EditorTab) {
  if (type === "transfer") return "transfer";
  if (mode === "simple" && (!tab || tab === "profile" || tab === "other")) return "simple";
  if (mode === "advanced" || tab || !type) return "advanced";
  return "simple";
}

const simpleFields = new Set(["game", "image", "name", "description", "systemPrompt", "scenarioTitle", "situation", "firstMessage"]);
const publishFields = new Set(["visibility", "category", "tags", "recommendedModel"]);

/** 간편 화면에 없는 필드의 오류는 반드시 해당 상세 탭에 표시한다. */
export function simpleSection(problem: DraftProblem): "profile" | "other" | undefined {
  if (problem.field && simpleFields.has(problem.field)) return "profile";
  if (problem.field && publishFields.has(problem.field)) return "other";
}
