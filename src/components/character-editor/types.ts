import type { StudioConfig } from "@/components/ai-image/types";
import type { CharacterDraft } from "@/lib/validation/character";

export type EditorCategory = { id: string; name: string };

export type EditorModel = {
  id: string;
  name: string;
  description: string;
  tier: string;
  cost: number;
};

export type EditorViewer = { name: string; adultVerified: boolean };

export type DraftUpdate = Partial<CharacterDraft> | ((draft: CharacterDraft) => Partial<CharacterDraft>);

export type TabProps = {
  draft: CharacterDraft;
  update: (update: DraftUpdate) => void;
};

/** AI 이미지 생성에 필요한 정보 (모델·스타일·비율) */
export type EditorImageConfig = StudioConfig;

/** 등록 심사 상태 */
export type EditorReview = { status: string; note: string };
