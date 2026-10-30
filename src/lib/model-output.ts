import type { CharacterChatSettings, CharacterModelConfig } from "@/db/schema";
import {
  DEFAULT_OUTPUT_MULTIPLIER,
  DEFAULT_THINKING_EFFORT,
  OUTPUT_MULTIPLIERS,
  OUTPUT_TOKEN_RATE,
  OUTPUT_TOKEN_UNIT,
  THINKING_BASE_TOKENS,
  THINKING_EFFORTS,
  THINKING_TOKEN_RATE,
  type OutputMultiplier,
  type ThinkingEffort,
} from "@/lib/config";

/*
 * 출력량·생각 과금의 모델별 값 (투킷 모델표 방식, 2026-10-30). 서버·클라이언트 공용 순수 함수.
 * 투킷은 Gemini 계열 기본 출력 1,300토큰, Claude·GPT 1,500토큰이고 Claude·GPT는 생각을 지원하지 않는다고 안내한다.
 */

type ModelLike = { id: string; cost: number; supportsReasoning?: boolean };

/** 기본 차감에 들어 있는 출력 토큰 (1x) */
export function outputBaseTokens(modelId: string) {
  return /^gemini-/.test(modelId) ? 1300 : 1500;
}

/** 출력량 배수의 출력 토큰 상한 */
export function outputTokenLimit(modelId: string, multiplier: number) {
  return Math.round(outputBaseTokens(modelId) * multiplier);
}

/** 넘친 출력 OUTPUT_TOKEN_UNIT토큰당 차감 (무료 모델 0, 최소 1드립) */
export function outputTokenPrice(cost: number) {
  return cost > 0 ? Math.max(1, Math.round(cost * OUTPUT_TOKEN_RATE)) : 0;
}

/** 생각(추론) 수준을 고를 수 있는 모델. Claude·GPT는 투킷처럼 지원하지 않는 것으로 본다 */
export function thinkingSupported(model: Pick<ModelLike, "id" | "supportsReasoning">) {
  return Boolean(model.supportsReasoning) && !/^(claude-|openai-gpt-)/.test(model.id);
}

/** 기본(THINKING_BASE_TOKENS)을 넘은 추론 100토큰당 차감 */
export function thinkingTokenPrice(model: ModelLike) {
  return thinkingSupported(model) && model.cost > 0 ? Math.max(1, Math.round(model.cost * THINKING_TOKEN_RATE)) : 0;
}

export function isOutputMultiplier(value: unknown): value is OutputMultiplier {
  return typeof value === "number" && (OUTPUT_MULTIPLIERS as readonly number[]).includes(value);
}

export function isThinkingEffort(value: unknown): value is ThinkingEffort {
  return typeof value === "string" && THINKING_EFFORTS.some((t) => t.value === value);
}

/**
 * 생각 단계를 Venice 생각 수준(lib/ai/venice-options.ts)으로 바꾼다. 빠름은 '끄기'(끌 수 없는 모델은 가장 낮은 수준),
 * 보통·깊음은 medium·high. 생각을 지원하지 않는 모델은 늘 끈다.
 */
export function veniceThinking(effort: ThinkingEffort, model: Pick<ModelLike, "id" | "supportsReasoning">) {
  if (!thinkingSupported(model)) return "none" as const;
  return effort === "high" ? ("high" as const) : effort === "mid" ? ("medium" as const) : ("none" as const);
}

/** 화면 표시: 1.25x */
export function multiplierLabel(multiplier: number) {
  return `${multiplier}x`;
}

export { OUTPUT_TOKEN_UNIT, THINKING_BASE_TOKENS };

/** 캐릭터 권장 출력량에서 이 모델에 쓸 값 (개별 설정에 있으면 그 값, 없으면 일괄 값) */
export function characterOutputFor(config: CharacterModelConfig | undefined, modelId: string) {
  if (!config) return null;
  const own = config.mode === "individual" ? config.models.find((m) => m.model === modelId) : undefined;
  const outputLevel = own?.outputLevel ?? config.outputLevel;
  const thinkingLevel = own?.thinkingLevel ?? config.thinkingLevel;
  return {
    outputLevel: isOutputMultiplier(outputLevel) ? outputLevel : DEFAULT_OUTPUT_MULTIPLIER,
    thinkingLevel: isThinkingEffort(thinkingLevel) ? thinkingLevel : DEFAULT_THINKING_EFFORT,
  };
}

/**
 * 2026-10-30 전 캐릭터의 제작자 답변 길이 단계(chatSettings.outputLevel 1~4)를 출력량 배수로 옮긴다.
 * 짧게·보통(약 800·1,500자)은 1x, 길게(약 3,000자)는 2x, 아주 길게(약 5,000자)는 3x. 값이 없거나 모르면 null.
 */
export function legacyMultiplier(outputLevel: unknown): OutputMultiplier | null {
  if (outputLevel === 1 || outputLevel === 2) return 1;
  if (outputLevel === 3) return 2;
  if (outputLevel === 4) return 3;
  return null;
}

/** 2026-10-30 전 제작자 생각 수준(chatSettings.thinkingLevel)을 생각 단계로 옮긴다. 끄기·낮음은 빠름 */
export function legacyThinkingEffort(thinkingLevel: unknown): ThinkingEffort | null {
  if (thinkingLevel === "none" || thinkingLevel === "low") return "low";
  if (thinkingLevel === "medium") return "mid";
  if (thinkingLevel === "high") return "high";
  return null;
}

/**
 * 이 캐릭터 대화의 기본 출력량·생각: 제작자 권장 최대 출력량(modelConfig) → 이전 제작자 설정(outputLevel·thinkingLevel) → 기본값.
 * 제작자 값은 잠금이 아니라 기본값이라 사용자가 채팅 설정에서 고른 값이 먼저다(chatOutputSettings).
 */
export function characterOutputDefaults(
  settings: Pick<CharacterChatSettings, "modelConfig" | "outputLevel" | "thinkingLevel"> | null | undefined,
  modelId: string,
): { multiplier: OutputMultiplier; thinking: ThinkingEffort } {
  const config = characterOutputFor(settings?.modelConfig, modelId);
  return {
    multiplier: config?.outputLevel ?? legacyMultiplier(settings?.outputLevel) ?? DEFAULT_OUTPUT_MULTIPLIER,
    thinking: config?.thinkingLevel ?? legacyThinkingEffort(settings?.thinkingLevel) ?? DEFAULT_THINKING_EFFORT,
  };
}

/**
 * 이번 답변에 쓸 출력량·생각 (서버 차감과 화면 예상 차감이 같이 쓴다). 사용자가 고른 값 → 캐릭터 기본값 순이고,
 * 무료 모델(cost 0)은 늘 1x·빠름이다(추가 차감이 없는 모델이라 출력 상한·생각도 늘리지 않는다).
 */
export function chatOutputSettings(opts: {
  model: { id: string; cost: number };
  settings: Pick<CharacterChatSettings, "modelConfig" | "outputLevel" | "thinkingLevel"> | null | undefined;
  requested?: { multiplier?: OutputMultiplier; thinking?: ThinkingEffort };
}): { multiplier: OutputMultiplier; thinking: ThinkingEffort } {
  if (opts.model.cost === 0) return { multiplier: 1, thinking: "low" };
  const defaults = characterOutputDefaults(opts.settings, opts.model.id);
  return { multiplier: opts.requested?.multiplier ?? defaults.multiplier, thinking: opts.requested?.thinking ?? defaults.thinking };
}
