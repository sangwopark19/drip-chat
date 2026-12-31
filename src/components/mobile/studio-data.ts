import { creationSteps, type GuideStep } from "@/components/character-editor/creation-steps";
import { readAffinity } from "@/components/character-editor/simple-draft";
import type { EditorCategory, EditorModel } from "@/components/character-editor/types";
import { pruneImageCast } from "@/lib/cast-assets";
import type { CreationType } from "@/lib/creation";
import type { reviewTransfer } from "@/lib/character-transfer";
import { checkDraft, emptyDraft, pruneDraft, publishRequirements, type CharacterDraft, type DraftProblem, type EditorTab } from "@/lib/validation/character";
import { emptyGame } from "@/lib/validation/game";
import { mobileCoverId, mobileStudioDraft, type StudioData } from "@/lib/validation/mobile-studio";

export type StudioRecord = {
  draftId: string; rev: number; editable: boolean; data: StudioData;
  visibility?: string; status?: string; reason?: string | null;
};
type Inventory = { name: string; lorebookCount: number; updatedAt: string };
export type WebCopy = Inventory & { id: string; version: string; rev: string; tagline: string; description: string | null };
export type Catalog = {
  items: (Inventory & { draftId: string; status: string; type?: string })[];
  categories: EditorCategory[]; models: EditorModel[]; webItems?: WebCopy[];
  canCreate: boolean; canUpload: boolean;
};

export function studioDraft(catalog: Catalog, kind: CreationType, record?: StudioRecord) {
  const draft = record ? mobileStudioDraft(record.data) : emptyDraft();
  draft.categoryId ??= catalog.categories[0]?.id ?? null;
  draft.recommendedModel ??= catalog.models.find(model => model.isDefault)?.id ?? catalog.models[0]?.id ?? null;
  draft.visibility = record?.visibility === "link" ? "link" : "public";
  if (kind === "game" && !draft.chatSettings.game) {
    draft.systemTemplate = "simulation";
    draft.chatSettings.game = emptyGame();
  }
  return draft;
}

/** 웹과 같은 원본 초안에서 허용된 필드만 옮긴다. URL은 제외하고 앱에서 검사한 이미지 ID만 보낸다. */
export function studioData(draft: CharacterDraft, nonCommercial = false): StudioData {
  const { name, description, systemPrompt, categoryId, tags, recommendedModel, chatSettings,
    scenarios, cast, keywordBooks, details, systemTemplate, tagline, aiSummary } = draft;
  const { title, situation, firstMessage } = scenarios[0];
  const { statusWindow, game, commands, modelConfig, lorebookMax, prioritizeUserKeywords } = chatSettings;
  const affinity = statusWindow && readAffinity(chatSettings);
  // 웹 편집기는 삭제된 인물·에셋의 참조를 저장할 때 정리한다. 빈 편집 칸은 임시 저장할 수 있게 남긴다.
  const actors = new Set(cast.map(member => member.id));
  const pictures = new Set(draft.images.map(image => image.id));
  const [cover, ...assets] = pruneImageCast(draft.images, actors);
  const coverId = mobileCoverId(cover?.url);
  if ((cover && (!coverId || cover.id !== "cover")) || draft.images.some(image => image.hidden)) throw Error("invalid_image");
  return {
    name, description, systemPrompt, title, situation, firstMessage, tags,
    categoryId: categoryId ?? "", recommendedModel: recommendedModel ?? "",
    scenarios: scenarios.map(({ castIds, firstSpeakerId, ...scene }) => ({
      ...scene,
      ...(castIds && { castIds: castIds.filter(id => actors.has(id)) }),
      ...(firstSpeakerId && actors.has(firstSpeakerId) && { firstSpeakerId }),
    })),
    cast: cast.map(({ imageId, ...member }) => ({ ...member, ...(imageId && pictures.has(imageId) && { imageId }) })),
    details, keywordBooks, systemTemplate, tagline, aiSummary, nonCommercial,
    commands: commands ?? [], modelConfig, lorebookMax, prioritizeUserKeywords,
    ...(coverId && { coverId, coverFace: cover.face }),
    assets: assets.map(({ id, url, emotion, code, castId, face }) => {
      const ref = mobileCoverId(url);
      if (!ref) throw Error("invalid_image");
      return { id, coverId: ref, emotion, code: code ?? "", castId, face };
    }),
    ...(game ? { game } : affinity ? { affinity } : statusWindow ? { statusWindow } : {}),
  };
}

const rows = (draft: CharacterDraft): Partial<Record<EditorTab, { id: string }[]>> => ({
  asset: draft.images, start: draft.scenarios, keyword: draft.keywordBooks, other: draft.chatSettings.commands,
});

/** 검토 요청에 더 필요한 항목. 저장할 때 버리는 빈 줄은 세지 않고, 번호는 화면에 보이는 순서로 돌려준다. */
export function studioRequired(draft: CharacterDraft, canUpload: boolean, data = pruneDraft(draft)): DraftProblem[] {
  const kept = rows(data), shown = rows(draft);
  return publishRequirements(data).filter(issue => issue.field !== "image" || canUpload).map(issue => {
    const id = issue.index === undefined ? undefined : kept[issue.tab]?.[issue.index]?.id;
    const index = id === undefined ? -1 : shown[issue.tab]?.findIndex(entry => entry.id === id) ?? -1;
    return index < 0 ? issue : { ...issue, index };
  });
}

/** 저장이나 검토 요청을 막는 항목. 값의 형식과 길이를 먼저 보고, 검토를 요청할 때만 필수 항목을 더 본다. */
export function studioIssues(draft: CharacterDraft, publish: boolean, canUpload: boolean): DraftProblem[] {
  const checked = checkDraft(draft, { publish: false });
  if (!checked.ok) return checked.problems;
  return publish ? studioRequired(draft, canUpload, checked.data) : [];
}

export function mobileTransfer(preview: ReturnType<typeof reviewTransfer>) {
  if (preview.markedAdult) throw Error("일반 작품으로 표시된 자료만 옮길 수 있어요.");
  return preview;
}

export function studioSteps(kind: CreationType, canUpload: boolean): GuideStep[] {
  return creationSteps(kind).flatMap(step => {
    const { target } = step;
    if (!canUpload && (target === "character-main-image" || target === "transfer-asset")) return [];
    if (target === "character-visibility") return [{ ...step, text: "전체 이용가 작품만 등록할 수 있어요. 공개 범위, 분류, 태그와 권장 모델을 확인하고 검토를 요청하세요." }];
    if (target === "character-main-image") return [{ ...step, text: "이용 권한이 있는 일반 작품용 파일을 선택하세요. 대표 이미지와 삽화는 검사와 작품 검토를 거쳐 독자에게 보여요." }];
    return [step];
  });
}
