import type { CharacterDraft, DraftField, DraftProblem } from "@/lib/validation/character";

/** 접힌 묶음(details) 안의 칸이면 묶음을 펼친다. 이번에 펼친 묶음을 돌려준다 */
export function reveal(field: Element) {
  const opened: HTMLDetailsElement[] = [];
  for (let box = field.closest("details"); box; box = box.parentElement?.closest("details") ?? null) {
    if (box.open) continue;
    box.open = true;
    opened.push(box);
  }
  return opened;
}

/** 필드가 없는 서버 오류나 검색으로 가려진 항목은 해당 탭의 안내로 돌아간다. */
export function problemTarget({ field, index = 0 }: DraftProblem, draft: CharacterDraft) {
  const book = draft.keywordBooks[index]?.id;
  const actor = draft.cast[index]?.id;
  const command = draft.chatSettings.commands?.[index]?.id;
  const targets: Record<DraftField, string> = {
    game: "game-settings",
    image: "character-main-image",
    coverImage: "character-cover-image",
    name: "character-name",
    tagline: "character-tagline",
    description: "character-description",
    systemPrompt: "character-prompt",
    aiSummary: "character-ai-summary",
    emotion: "asset-emotion-" + draft.images[index]?.id,
    castName: "cast-name-" + actor,
    castAliases: "cast-alias-" + actor,
    castKeywords: "cast-keyword-" + actor,
    castRole: "cast-role-" + actor,
    castCard: "cast-profile-" + actor,
    scenarioTitle: "scenario-title",
    situation: "scenario-situation",
    firstMessage: "scenario-first-message",
    recommendedPersonas: "scenario-personas",
    lorebookTitle: "lore-title-" + book,
    lorebookContent: "lore-content-" + book,
    lorebookKeywords: "lore-keyword-" + book,
    commandName: "command-name-" + command,
    commandInstruction: "command-instruction-" + command,
    visibility: "character-visibility",
    category: "character-category",
    tags: "character-tags",
    recommendedModel: "character-model",
  };
  return field && targets[field];
}
