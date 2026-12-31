import { CHARACTER_AI_SUMMARY_MAX } from "@/lib/config";
import { introLimit, storedIntroduction } from "@/lib/intro-design";
import { DEFAULT_SYSTEM_TEMPLATE } from "@/lib/system-template";
import { isEmptyCastMember } from "@/lib/validation/cast";
import {
  DEFAULT_MODEL_CONFIG,
  DRAFT_LIMITS,
  isEmptyCommand,
  isEmptyKeywordBook,
  type CharacterDraft,
  type DraftField,
  type DraftProblem,
  type EditorTab,
} from "@/lib/validation/character";
import { readAffinity } from "./simple-draft";
import type { EditorModel } from "./types";

/** 모델 목록에 기본 모델 표시가 있으면 그 모델, 없으면 첫 모델 (목록은 관리자 정렬 순서) */
export function defaultModelOf(models: EditorModel[]) {
  return models.find((m) => m.isDefault) ?? models[0];
}

/**
 * 권장 모델은 필수다. 비어 있거나 지금 쓸 수 없는 모델이면 기본 모델을 넣는다(투킷도 기본값이 들어가 있다).
 * 등록 탭을 열 때와, 수정 화면에서 등록 탭을 거치지 않고 「수정 완료」를 누를 때 같은 규칙을 쓴다. 바꿀 것이 없으면 받은 초안을 그대로 돌려준다.
 */
export function withRecommendedModel(draft: CharacterDraft, models: EditorModel[]): CharacterDraft {
  const fallback = defaultModelOf(models);
  if (!fallback || (draft.recommendedModel && models.some((m) => m.id === draft.recommendedModel))) return draft;
  return { ...draft, recommendedModel: fallback.id };
}

/**
 * 고친 것이 있는지 비교할 때 쓰는 초안. 편집기가 스스로 채운 기본 모델은 저장된 쪽에도 똑같이 넣어 '바뀐 것'으로 세지 않는다.
 * 비교에만 쓴다. 저장할 때는 withRecommendedModel로 채운 초안을 보낸다.
 */
export function draftKey(draft: CharacterDraft, models: EditorModel[]) {
  return JSON.stringify(withRecommendedModel(draft, models));
}

/** 간편 모드에 보이지 않지만 함께 저장되는 값이 있는지. 기본값과 쓰다 만 빈 항목은 세지 않는다. */
export function hasHiddenSettings(d: CharacterDraft): boolean {
  const s = d.chatSettings;
  return Boolean(
    d.tagline.trim() || d.coverImage || d.aiSummary.trim() || d.worldId || d.images.length > 1
    || Object.values(d.details).some((v) => (Array.isArray(v) ? v.length > 0 : Boolean(v?.trim())))
    || d.cast.some((m) => !isEmptyCastMember(m))
    || d.keywordBooks.some((b) => !isEmptyKeywordBook(b))
    || s.commands?.some((c) => !isEmptyCommand(c))
    || d.scenarios.some((x) => x.date || x.location || x.playGuide.trim() || x.replySuggestions.some((r) => r.trim())
      || x.recommendedPersonas?.some((p) => p.name.trim() || p.description.trim()) || x.castIds?.length || x.firstSpeakerId)
    // 게임은 시뮬레이션 템플릿과 게임 상태창을 자동으로 쓴다.
    || (!s.game && (d.systemTemplate !== DEFAULT_SYSTEM_TEMPLATE || !readAffinity(s)))
    || JSON.stringify(s.modelConfig) !== JSON.stringify(DEFAULT_MODEL_CONFIG),
  );
}

export type MissingItem = { label: string; problem: DraftProblem };

/**
 * 채팅 테스트를 막고 있는 항목을 화면의 칸 이름으로 돌려준다. canPreview(lib/validation/character.ts)와 같은 조건이라
 * 목록이 비어 있으면 테스트할 수 있다. simple은 지금 모드의 칸 이름을 쓰려고 받는다.
 */
export function previewMissing(draft: CharacterDraft, scenarioIndex: number, simple: boolean): MissingItem[] {
  const items: MissingItem[] = [];
  const add = (tab: EditorTab, field: DraftField, label: string, index?: number) =>
    items.push({ label, problem: { tab, field, message: label, ...(index === undefined ? {} : { index }) } });
  const over = (label: string) => `${label} 글자 수`;
  const game = Boolean(draft.chatSettings.game);

  if (!draft.name.trim()) add("profile", "name", game ? "게임 제목" : "캐릭터 이름");
  if (draft.description.length > introLimit(draft.introFormat)) add("profile", "description", over("작품 소개"));
  else if (!storedIntroduction(draft).description.trim()) add("profile", "description", "작품 소개");
  if (!draft.images[0]) add("profile", "image", "대표 이미지");
  if (!draft.systemPrompt.trim()) add("details", "systemPrompt", game ? "세계관과 등장인물" : simple ? "성격과 말투" : "상세 프롬프트");
  if (draft.aiSummary.length > CHARACTER_AI_SUMMARY_MAX) add("details", "aiSummary", over("AI용 인물 요약"));

  const index = draft.scenarios[scenarioIndex] ? scenarioIndex : 0;
  const scene = draft.scenarios[index];
  if (!scene) add("start", "situation", "시작 상황");
  else {
    if (!scene.title.trim()) add("start", "scenarioTitle", "시작 설정 이름", index);
    if (!scene.situation.trim()) add("start", "situation", "첫 상황", index);
    else if (scene.situation.length > DRAFT_LIMITS.situation) add("start", "situation", over("첫 상황"), index);
    if (!scene.firstMessage.trim()) add("start", "firstMessage", "첫 대사", index);
    else if (scene.firstMessage.length > DRAFT_LIMITS.firstMessage) add("start", "firstMessage", over("첫 대사"), index);
    if (scene.recommendedPersonas?.some((p) => !p.name.trim() !== !p.description.trim())) add("start", "recommendedPersonas", "추천 페르소나", index);
  }
  return items;
}
