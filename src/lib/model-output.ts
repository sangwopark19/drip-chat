import type { CharacterChatSettings, CharacterModelConfig } from "@/db/schema";
import {
  DEFAULT_OUTPUT_MULTIPLIER,
  DEFAULT_THINKING_EFFORT,
  LENGTH_STEP_PERCENT,
  OUTPUT_MULTIPLIERS,
  THINKING_EFFORTS,
  THINKING_PRICE_PERCENT,
  type OutputMultiplier,
  type ThinkingEffort,
} from "@/lib/config";

/*
 * 출력량·생각의 모델별 값과 고정가. 서버·클라이언트 공용 순수 함수.
 * 기본 출력 토큰(Gemini 1,300·그 밖 1,500)은 투킷 모델표를 따랐고(2026-10-30), 고정가는 2026-12-22 정액제에서 정했다.
 * 실측에서 생각 수준대로 생각하지 않은 모델은 생각 미지원으로 둔다(THINKING_UNCONTROLLED).
 */

type ModelLike = { id: string; cost: number; supportsReasoning?: boolean };

/** 1배 답변의 출력 토큰 */
export function outputBaseTokens(modelId: string) {
  return /^gemini-/.test(modelId) ? 1300 : 1500;
}

/** 출력량 배수의 출력 토큰 상한 */
export function outputTokenLimit(modelId: string, multiplier: number) {
  return Math.round(outputBaseTokens(modelId) * multiplier);
}

/** 모델 가격의 percent%를 정수로 (무료 모델 0, 유료 모델은 최소 1) */
function share(cost: number, percent: number) {
  return cost > 0 && percent > 0 ? Math.max(1, Math.round((cost * percent) / 100)) : 0;
}

/** 배수를 높였을 때 답변이 실제로 길어지는 정도: 배수를 따라감 · 덜 길어짐 · 2배에서 멈춤 (실측은 docs/ARCHITECTURE.md '정액제') */
export function lengthResponse(modelId: string): keyof typeof LENGTH_STEP_PERCENT {
  if (modelId === "gemini-helium") return "little";
  return /^(gemini-|openai-gpt-)/.test(modelId) ? "follows" : "partial";
}

/** 배수를 높여도 어느 선부터 더 길어지지 않는 모델은 고르기 전에 알린다 */
export function lengthNote(model: Pick<ModelLike, "id"> & { name: string }): string | null {
  return lengthResponse(model.id) === "little" ? `${model.name}은 2배보다 높여도 답변이 더 길어지지 않는 편이에요.` : null;
}

/** 출력량 배수의 고정가. 1배까지는 0이고, 보내기 전에 한 번만 받는다 */
export function lengthPrice(model: Pick<ModelLike, "id" | "cost">, multiplier: number) {
  return share(model.cost, LENGTH_STEP_PERCENT[lengthResponse(model.id)] * Math.max(0, multiplier - 1));
}

/**
 * 기본 길이(1배) 답변의 본문 글자 수 어림(공백 포함). 요금 안내에 보여 준다.
 * 2026-12-22 실측(scripts/reply-probe.ts, 모델마다 16~40회)의 중앙값을 100자 단위로 내린 값이고, 재지 않은 모델은 넣지 않는다.
 * GPT-6 Sol과 Gemini 4 Hydrogen은 이날 재지 않아 앞선 실측 값(Sol 2026-10-30~12-14, Hydrogen 2026-12-07)을 같은 단위로 내렸다.
 */
const REPLY_CHARS: Record<string, number> = {
  "openai-gpt-6-luna": 1500,
  "openai-gpt-61-terra": 1900,
  "openai-gpt-6-sol": 1600,
  "gemini-3-8-flash": 2000,
  "gemini-helium": 1800,
  "gemini-4-hydrogen": 1600,
  "gemini-4-carbon": 1900,
  "claude-sonnet-5-5": 1300,
  "claude-opus-5-5": 1200,
};

export function replyChars(modelId: string): number | null {
  return REPLY_CHARS[modelId] ?? null;
}

/**
 * 추론 모델이지만 생각 수준(reasoning_effort)대로 생각하지 않아 보통·깊음을 고를 수 없는 모델. 2026-10-30 출력량 2x 실측(scripts/reply-probe.ts --thinking):
 * - Gemini 3.8 Flash: 보통(medium)은 16회 모두 숨은 추론이 없어 빠름과 같았고, 깊음(high)은 추론을 reasoning_tokens 없이 출력 토큰에 섞어
 *   보내며 16회 중 8회가 출력 상한의 2배(13,396토큰)까지 생각하다 잘렸다(본문 약 750자).
 * - Qwen 3.7 Plus: 보통 14회·깊음 4회 모두 출력 상한(5,100·7,100토큰)을 추론에 다 써서 잘렸다(17회는 빈 답변).
 * - Kimi K2.6: 보통은 추론이 1,051~5,570토큰으로 들쭉날쭉해 7회 중 4회가 출력 상한(5,850)에 걸렸고(4회 빈 답변), 깊음은 2회 모두
 *   9,200토큰 넘게 생각하다 빈 답변으로 잘렸다. 초당 약 30토큰이라 여유분을 늘리면 채팅 제한 시간(280초)에 걸린다.
 * - Gemini 4 Argon(2026-11-02 출력량 2x): 보통은 4회 모두 추론 0으로 빠름과 같았고, 깊음은 추론을 reasoning_tokens 없이 출력에 섞어
 *   보냈다(본문 2,937자에 출력 3,262토큰, 빠름은 같은 길이에 약 1,800토큰).
 * - Gemini 4 Carbon·Hydrogen(2026-12-07 출력량 1x, 보통 각 4회): Carbon은 추론이 162·479·5,047·8,997토큰으로 흩어져 1회가 빈 답변이었고,
 *   Hydrogen은 평균 5,439토큰으로 보통 여유분(2,000)을 크게 넘었다. 두 모델 모두 빠름에는 생각 수준 low를 보낸다(lib/ai/venice-options.ts).
 * - Gemini Helium(2026-12-22): 생각을 끌 수 없어 늘 가장 낮은 수준(minimal)을 보낸다(lib/ai/venice-options.ts). 보통·깊음은 고르지 못한다.
 * Gemini 3.8 Flash·Gemini 4 Argon·Qwen 3.7 Plus는 Venice 모델 정보도 생각 수준 조절 미지원(supportsReasoningEffort: false)이다.
 */
const THINKING_UNCONTROLLED = new Set([
  "gemini-3-8-flash",
  "gemini-4-argon",
  "gemini-4-carbon",
  "gemini-4-hydrogen",
  "gemini-helium",
  "qwen-3-7-plus",
  "kimi-k2-6",
]);

/** 생각을 고를 수 없는 모델 안내 (이용자 목록에 있는 모델 계열) */
export const THINKING_UNSUPPORTED_NOTE = "Claude · GPT · Gemini 모델은 생각을 지원하지 않아, 조절해도 적용되지 않고 값도 붙지 않아요";

/** 생각(추론) 수준을 고를 수 있는 모델. Claude·GPT는 투킷처럼 지원하지 않는 것으로 보고, 생각 수준대로 생각하지 않는 모델도 뺀다 */
export function thinkingSupported(model: Pick<ModelLike, "id" | "supportsReasoning">) {
  return Boolean(model.supportsReasoning) && !/^(claude-|openai-gpt-)/.test(model.id) && !THINKING_UNCONTROLLED.has(model.id);
}

/** 생각 단계의 고정가. 빠름이거나 생각을 지원하지 않는 모델이면 0 */
export function thinkingPrice(model: ModelLike, thinking: ThinkingEffort) {
  return thinkingSupported(model) ? share(model.cost, THINKING_PRICE_PERCENT[thinking]) : 0;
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

/** 화면 표시: 1.25배 */
export function multiplierLabel(multiplier: number) {
  if (multiplier === 0.5) return "아주 짧게 0.5배";
  if (multiplier === 0.75) return "짧게 0.75배";
  return `${multiplier}배`;
}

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
 * 이번 답변에 쓸 출력량·생각 (서버 차감과 화면 표시가 같이 쓴다). 사용자가 고른 값 → 캐릭터 기본값 순이고,
 * 무료 모델(cost 0)은 늘 1x·빠름이다(고정가를 받지 않는 모델이라 출력 상한·생각도 늘리지 않는다).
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
