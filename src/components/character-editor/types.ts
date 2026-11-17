import type { WorkspaceConfig } from "@/components/ai-image/types";
import type { CharacterDraft, DraftField, DraftProblem } from "@/lib/validation/character";

export type EditorCategory = { id: string; name: string };

export type EditorModel = {
  id: string;
  name: string;
  description: string;
  tier: string;
  cost: number;
  /** 생각(추론) 수준을 지원하는지 (ai_models.supports_reasoning) */
  supportsReasoning: boolean;
  /** 관리자가 정한 기본 모델 (권장 모델 「(기본)」 표시·초기값) */
  isDefault?: boolean;
};

/** adultOpen: 사이트가 성인 콘텐츠를 노출 중인지 (꺼져 있으면 성인 캐릭터로 새로 지정할 수 없고 이용 대상 설정을 숨긴다) */
export type EditorViewer = { name: string; adultVerified: boolean; adultOpen: boolean };

export type DraftUpdate = Partial<CharacterDraft> | ((draft: CharacterDraft) => Partial<CharacterDraft>);

export type TabProps = {
  draft: CharacterDraft;
  update: (update: DraftUpdate) => void;
  /**
   * 마지막 등록 시도에서 나온 필수 항목 문제(투킷처럼 해당 입력칸을 빨간 테두리로 표시). 등록을 누르기 전에는 빈 배열.
   * 입력하면 그 칸의 문제는 화면이 지운다(hasProblem은 현재 초안으로 다시 계산한다).
   */
  problems: DraftProblem[];
};

/** 이 탭의 문제 중 field(·index)에 해당하는 것이 있는지 */
export function hasProblem(problems: DraftProblem[], field: DraftField, index?: number) {
  return problems.some((p) => p.field === field && (index === undefined || p.index === index));
}

/** AI 이미지 생성 화면 설정 (생성 방식별 가격·성인 이미지·모의 모드) */
export type EditorImageConfig = WorkspaceConfig;

/** 등록 심사 상태 */
export type EditorReview = { status: string; note: string };
