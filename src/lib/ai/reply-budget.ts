import { OUTPUT_LEVELS, type OutputLevel, type ThinkingLevel } from "@/lib/config";

/*
 * 채팅 답변의 출력 상한(max_tokens). Venice는 숨은 추론 토큰도 출력 상한에 넣어 센다
 * (https://docs.venice.ai/api-reference/endpoint/chat/completions 의 max_completion_tokens).
 * 상한 = 답변 길이 단계의 목표 글자 수 × 여유 배수 × 모델 계열의 글자당 토큰 + 상태 태그 + 숨은 추론 여유분.
 * 상한은 잘림을 막는 값이라 실제 청구는 쓴 만큼이다.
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

/** 목표 글자 수보다 길게 써도 자르지 않도록 둔 여유 배수. 실측 최대는 Kimi '보통' 2.18배(4,364자)·Sonnet 1.79배였다 */
const OVERSHOOT = 2.5;
/** 상태 태그 줄(date·location·emotion·photo) */
const STATUS_TOKENS = 100;

/**
 * 생각을 끌 수 없어 '생각 끄기'에도 추론이 출력 상한을 먹는 모델의 여유분(2026-10-26 4단계 × 6회 실측 최대를 넘게 잡았다).
 * - Claude Opus 5.5: 생각 수준 low를 보낸다(venice-options.ts). 숨은 출력은 단계별 평균 97~194·최대 651토큰이었다.
 * - Gemini 3.1 Pro: 가장 낮은 수준(low)도 생각하고 minimal·reasoning 끄기로도 줄지 않는다. 보고된 추론은 단계별 평균 1,783~3,323·최대 6,517토큰이었다.
 */
const HIDDEN_REASONING: Record<string, number> = {
  "claude-opus-5-5": 1000,
  "gemini-3-1-pro-preview": 8000,
};
/** 생각 수준을 켰을 때 더하는 추론 여유분 */
const THINKING_RESERVE = 2000;

/** 모델 계열의 한국어 1글자당 출력 토큰 */
export function tokensPerChar(modelId: string) {
  return TOKENS_PER_CHAR.find(([pattern]) => pattern.test(modelId))?.[1] ?? DEFAULT_TOKENS_PER_CHAR;
}

/**
 * 답변 출력 상한. model.maxOutputTokens(ai_models, Venice 모델 정보의 최대 출력)를 넘지 않는다.
 * thinking: 실제로 보내는 생각 수준(추론 미지원 모델은 none).
 */
export function replyMaxTokens(opts: {
  model: { id: string; maxOutputTokens?: number };
  outputLevel: OutputLevel;
  thinking: ThinkingLevel;
}) {
  const level = OUTPUT_LEVELS.find((l) => l.value === opts.outputLevel) ?? OUTPUT_LEVELS[1];
  const hidden = HIDDEN_REASONING[opts.model.id] ?? 0;
  const reserve = opts.thinking === "none" ? hidden : Math.max(hidden, THINKING_RESERVE);
  const tokens = Math.ceil(level.chars * OVERSHOOT * tokensPerChar(opts.model.id)) + STATUS_TOKENS + reserve;
  return opts.model.maxOutputTokens ? Math.min(tokens, opts.model.maxOutputTokens) : tokens;
}
