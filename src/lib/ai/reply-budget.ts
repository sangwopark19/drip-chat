import type { ThinkingLevel } from "@/lib/config";
import { outputTokenLimit } from "@/lib/model-output";

/*
 * 채팅 답변의 출력 상한(max_tokens)과 프롬프트에 지시할 본문 분량 (투킷식 출력량 배수, 2026-10-30).
 * - 보이는 본문 출력 토큰 상한 = 모델 기본 출력 토큰(gemini-* 1,300, 그 밖 1,500) × 출력량 배수 (lib/model-output.ts의 outputTokenLimit).
 * - 프롬프트에는 그 상한의 85%를 모델 계열의 글자당 토큰으로 바꾼 글자 수를 지시해, 조금 넘쳐 써도 상한 안에서 끝나게 한다.
 * - Venice는 숨은 추론 토큰도 출력 상한에 넣어 세므로(https://docs.venice.ai/api-reference/endpoint/chat/completions 의
 *   max_completion_tokens) 상한 = 본문 상한 + 상태 태그 + 추론 여유분이다. 상한은 잘림을 막는 값이라 실제 청구는 쓴 만큼이다.
 */

/**
 * 한국어 본문 1글자당 출력 토큰(2026-10-21 시드 캐릭터 답변 50개 실측, Qwen은 2026-10-26 답변 24개 중앙값 0.53·최대 0.58).
 * Claude는 Opus 본문을 Haiku로 다시 잰 1.08~1.12의 위쪽이다. 처음 보는 계열은 가장 큰 Claude 값으로 잡는다.
 */
const TOKENS_PER_CHAR: [RegExp, number][] = [
  [/^claude-/, 1.1],
  [/^gemini-/, 0.6],
  [/^openai-gpt-/, 0.64],
  [/glm|abliteration/, 0.83],
  [/^deepseek-/, 0.73],
  [/^kimi-/, 0.86],
  [/^qwen-/, 0.6],
];
const DEFAULT_TOKENS_PER_CHAR = 1.1;

/** 본문 상한 중 프롬프트로 지시하는 몫. 모델이 지시보다 조금 길게 써도(실측 1.1~1.3배) 상한에 덜 걸리게 둔다 */
const TARGET_SHARE = 0.85;
/** 상태 태그 줄(date·location·emotion·photo) */
export const STATUS_TOKENS = 100;

/**
 * 생각을 끌 수 없어 '생각 끄기'에도 추론이 출력 상한을 먹는 모델의 여유분(2026-10-26 4단계 × 6회 실측 최대를 넘게 잡았다).
 * - Claude Opus 5.5: 생각 수준 low를 보낸다(venice-options.ts). 숨은 출력은 단계별 평균 97~194·최대 651토큰이었다.
 * - Gemini 3.1 Pro: 가장 낮은 수준(low)도 생각하고 minimal·reasoning 끄기로도 줄지 않는다. 보고된 추론은 단계별 평균 1,783~3,323·최대 6,517토큰이었다.
 */
const HIDDEN_REASONING: Record<string, number> = {
  "claude-opus-5-5": 1000,
  "gemini-3-1-pro-preview": 8000,
};
/** 생각 수준을 켰을 때 더하는 추론 여유분 (생각 단계 보통 = medium, 깊음 = high) */
const THINKING_RESERVE: Record<ThinkingLevel, number> = { none: 0, low: 2000, medium: 2000, high: 4000 };

/** 모델 계열의 한국어 1글자당 출력 토큰 */
export function tokensPerChar(modelId: string) {
  return TOKENS_PER_CHAR.find(([pattern]) => pattern.test(modelId))?.[1] ?? DEFAULT_TOKENS_PER_CHAR;
}

/** 프롬프트에 지시할 본문 글자 수 (상태 태그 제외, 공백 포함, 50자 단위). 예: Gemini 3.8 Flash 1x 1,850자, Claude 1x 1,150자 */
export function replyTargetChars(modelId: string, multiplier: number): number {
  return Math.round((outputTokenLimit(modelId, multiplier) * TARGET_SHARE) / tokensPerChar(modelId) / 50) * 50;
}

/**
 * 출력 상한 안에서 추론에 남겨 두는 토큰. 생각을 끌 수 없는 모델은 숨은 추론만큼, 생각을 켜면 그 수준의 여유분만큼(둘 중 큰 값).
 * 답변 뒤 생각 추가 차감도 이 값까지만 센다(lib/chat/pricing.ts).
 */
export function reasoningReserve(modelId: string, thinking: ThinkingLevel): number {
  return Math.max(HIDDEN_REASONING[modelId] ?? 0, THINKING_RESERVE[thinking]);
}

/**
 * 답변 출력 상한 = 본문 상한(outputTokenLimit) + 상태 태그 + 추론 여유분. model.maxOutputTokens(ai_models, Venice 모델 정보의 최대 출력)를 넘지 않는다.
 * thinking: 실제로 보내는 생각 수준(lib/model-output.ts의 veniceThinking, 생각을 지원하지 않는 모델은 none).
 */
export function replyMaxTokens(opts: { model: { id: string; maxOutputTokens?: number }; multiplier: number; thinking: ThinkingLevel }): number {
  const tokens = outputTokenLimit(opts.model.id, opts.multiplier) + STATUS_TOKENS + reasoningReserve(opts.model.id, opts.thinking);
  return opts.model.maxOutputTokens ? Math.min(tokens, opts.model.maxOutputTokens) : tokens;
}
