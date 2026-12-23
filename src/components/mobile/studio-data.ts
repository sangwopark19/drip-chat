import { creationSteps, type GuideStep } from "@/components/character-editor/creation-steps";
import { patchAffinity, readAffinity } from "@/components/character-editor/simple-draft";
import type { EditorCategory } from "@/components/character-editor/types";
import type { CreationType } from "@/lib/creation";
import type { reviewTransfer } from "@/lib/character-transfer";
import { emptyDraft, type CharacterDraft } from "@/lib/validation/character";
import { emptyGame, type GameConfig } from "@/lib/validation/game";

export type StudioData = {
  name: string; description: string; systemPrompt: string;
  title: string; situation: string; firstMessage: string;
  tags: string[]; categoryId: string; recommendedModel: string;
  coverId?: string; game?: GameConfig; affinity?: NonNullable<ReturnType<typeof readAffinity>>;
};
export type StudioRecord = {
  draftId: string; rev: number; editable: boolean; data: StudioData;
  visibility?: string; status?: string; reason?: string | null;
};
export type WebCopy = { id: string; name: string; version: string; rev: string; tagline: string; description: string | null };
export type Catalog = {
  items: { draftId: string; name: string; status: string; type?: string }[];
  categories: EditorCategory[]; models: EditorCategory[]; webItems?: WebCopy[];
  canCreate: boolean; canUpload: boolean;
};

export function studioDraft(catalog: Catalog, kind: CreationType, record?: StudioRecord) {
  const draft = emptyDraft();
  const data = record?.data;
  draft.categoryId = data?.categoryId ?? catalog.categories[0]?.id ?? null;
  draft.recommendedModel = data?.recommendedModel ?? catalog.models[0]?.id ?? null;
  draft.visibility = record?.visibility === "link" ? "link" : "public";
  if (data) {
    const { name, description, systemPrompt, tags, title, situation, firstMessage } = data;
    Object.assign(draft, { name, description, systemPrompt, tags });
    Object.assign(draft.scenarios[0], { title, situation, firstMessage });
  }
  if (data?.game || kind === "game") {
    draft.systemTemplate = "simulation";
    draft.chatSettings.game = data?.game ?? emptyGame();
  } else if (data?.affinity) draft.chatSettings = patchAffinity(draft.chatSettings, data.affinity);
  return draft;
}

/** 앱이 편집할 수 있는 열만 보낸다. 웹의 등급·소유권·파일 URL·공개 전용 옵션은 전송하지 않는다. */
export function studioData(draft: CharacterDraft, coverId?: string): StudioData {
  const { name, description, systemPrompt, categoryId, tags, recommendedModel, chatSettings } = draft;
  const { title, situation, firstMessage } = draft.scenarios[0];
  const affinity = chatSettings.statusWindow && readAffinity(chatSettings);
  return {
    name, description, systemPrompt, title, situation, firstMessage, tags,
    categoryId: categoryId ?? "", recommendedModel: recommendedModel ?? "",
    ...(coverId && { coverId }), ...(chatSettings.game && { game: chatSettings.game }), ...(affinity && { affinity }),
  };
}

export function mobileTransfer(preview: ReturnType<typeof reviewTransfer>) {
  if (preview.markedAdult) throw Error("일반 작품으로 표시된 자료만 옮길 수 있어요.");
  const skipped = new Set(["book", "aiSummary", "playGuide", "tagline"]);
  const rows = preview.rows.filter(row => !skipped.has(row.key)).map(row => {
    if (row.key !== "scene") return row;
    const { title, situation, firstMessage } = row.scene;
    return {
      ...row, text: [situation, firstMessage].filter(Boolean).join("\n"),
      scene: { title, situation, firstMessage, playGuide: "", replySuggestions: [] },
    };
  });
  if (!rows.length) throw Error("앱에서 옮길 수 있는 항목이 없어요. 원문과 첫 장면을 확인해 주세요.");
  const warnings = [...preview.warnings, "앱에서는 일반 작품의 첫 장면 하나만 선택할 수 있어요. 로어북, 한 줄 소개, AI 요약과 장면의 부가 설정은 제외돼요."];
  return { ...preview, warnings, rows, slots: 1 };
}

// 공통 가이드 중 앱에서 열 수 있는 입력칸만 고른다. 웹 전용 AI 도구, 다중 장면과 비공개 등록은 안내하지 않는다.
export function studioSteps(kind: CreationType, canUpload: boolean): GuideStep[] {
  return creationSteps(kind).flatMap(step => {
    const { target } = step;
    if (kind === "transfer") {
      if (step.appNote === "local") return [{ ...step, text: "원문은 이 기기에서 나눠요. 제목이 없는 글은 비공개 설정으로 넣어요. 공개 항목은 직접 확인하세요." }];
      if (step.appNote === "save") return [{ ...step, text: "적용한 뒤 첫 장면과 태그를 확인하고 임시 저장을 누르세요." }];
      return [step];
    }
    if (!target || ["transfer-cast", "transfer-asset", "transfer-lorebook", "transfer-command"].includes(target)) return [];
    if (target === "character-main-image" && !canUpload) return [];
    if (target === "character-visibility") return [{ ...step, text: "일반 작품만 등록할 수 있어요. 공개 범위와 분류, 태그, 권장 모델을 확인하고 검토를 요청하세요." }];
    if (target === "scenario-first-message") return [{ ...step, title: "첫 대사", text: "독자가 답하기 좋은 짧은 말로 장면을 열어 주세요." }];
    if (target === "scenario-situation") return [{ ...step, text: "독자가 처음 보는 장면이에요. 비밀은 AI 설정에만 적으세요." }];
    if (target === "character-main-image") return [{ ...step, text: "이용 권한이 있는 일반 작품용 파일을 선택하세요. 검사 후 저장한 표지만 독자에게 보여요." }];
    return [step];
  });
}
