import type { ThinkingLevel } from "@/lib/config";
import { outputTokenLimit } from "@/lib/model-output";

/*
 * 채팅 답변의 출력 상한(max_tokens)과 프롬프트에 지시할 본문 분량 (투킷식 출력량 배수, 2026-10-30).
 * - 보이는 본문 출력 토큰 상한 = 모델 기본 출력 토큰(gemini-* 1,300, 그 밖 1,500) × 출력량 배수 (lib/model-output.ts의 outputTokenLimit).
 * - 프롬프트에는 그 상한의 85%를 모델 계열의 글자당 토큰으로 바꾼 글자 수를 지시해, 조금 넘쳐 써도 상한 안에서 끝나게 한다.
 * - Venice는 숨은 추론 토큰도 출력 상한에 넣어 세므로(https://docs.venice.ai/api-reference/endpoint/chat/completions 의
 *   max_completion_tokens) 상한 = 본문 상한 + 넘침 여유 + 상태 태그 + 추론 여유분이다. 상한은 잘림을 막는 값이라 실제 청구는 쓴 만큼이고,
 *   본문 추가 차감은 본문 상한까지만 센다(lib/chat/pricing.ts).
 */

/**
 * 한국어 본문 1글자당 출력 토큰. 2026-10-30 출력량 배수 실측(scripts/reply-probe.ts, 계열마다 잘리지 않은 답변 42~96개)에서 보이는 출력 토큰을
 * 본문 글자 수로 회귀한 기울기(괄호는 상태 태그 몫을 뺀 글자당 값의 90번째)의 위쪽이다: Claude 1.09(1.11)·Gemini 0.63(0.65)·GPT 0.60(0.62)·
 * GLM 0.82(0.84)·DeepSeek 0.73(0.76)·Kimi 0.86(0.88)·Qwen 0.51(최대 0.53). 상태 태그 줄 등 고정분은 절편으로 따로 나와 50~135토큰이었다.
 * 처음 보는 계열은 가장 큰 Claude 값으로 잡는다.
 */
const TOKENS_PER_CHAR: [RegExp, number][] = [
  [/^claude-/, 1.1],
  [/^gemini-/, 0.65],
  [/^openai-gpt-/, 0.62],
  [/glm|abliteration/, 0.84],
  [/^deepseek-/, 0.76],
  [/^kimi-/, 0.88],
  [/^qwen-/, 0.53],
];
const DEFAULT_TOKENS_PER_CHAR = 1.1;

/** 본문 상한 중 프롬프트로 지시하는 몫. 모델이 지시보다 조금 길게 써도(실측 1.1~1.3배) 상한에 덜 걸리게 둔다 */
const TARGET_SHARE = 0.85;
/**
 * 지시보다 길게 써도 잘리지 않게 출력 상한에 더 열어 두는 몫(본문 상한의 25%). 이 몫은 추가 차감에 세지 않는다.
 * 2026-10-30 실측에서 본문 토큰은 본문 상한의 최대 1.03배(Claude·Kimi·Qwen 1x)·1.33배(Gemini 3.8 Flash 2x)였고,
 * 이 여유가 없을 때 Claude Haiku·Sonnet 1x가 16회 중 1회씩 상한에 걸려 잘렸다.
 */
const OVERRUN_SHARE = 0.25;
/** 상태 태그 줄(date·location·emotion·photo) */
export const STATUS_TOKENS = 100;

/**
 * 생각을 끌 수 없어 '생각 끄기'에도 추론이 출력 상한을 먹는 모델의 여유분(실측 최대를 넘게 잡았다).
 * - Claude Opus 5.5: 생각 수준 low를 보낸다(venice-options.ts). 숨은 출력은 reasoning_tokens 없이 출력 토큰에 섞여 오고, 대개 100~350토큰이지만
 *   가끔 튄다. 2026-10-26 4단계 × 6회 최대 651토큰, 2026-10-30 1x 16회 중 2회가 약 1,300·1,550토큰으로 그때 여유분(1,000)을 넘겨 잘렸다.
 * - Gemini 3.1 Pro: 가장 낮은 수준(low)도 생각하고 minimal·reasoning 끄기로도 줄지 않는다. 보고된 추론은 단계별 평균 1,783~3,323·최대 6,517토큰이었다.
 * - Gemini 4 Hydrogen: 생각 수준 low를 보내도(venice-options.ts) 생각한다. 2026-12-07 1x 16회의 보고된 추론은 평균 2,284·최대 3,693토큰이고
 *   여유분 없는 상한(1,725)으로는 16회 중 13회가 넘쳤다. 2x 4회는 최대 1,700, minimal 8회는 평균 3,324토큰이었다. 초당 약 148토큰이라
 *   여유분을 다 써도 1분 안에 끝난다. 추론은 reasoning_tokens로 보고돼 본문 추가 차감에 섞이지 않는다.
 * - Gemini Helium: 생각 수준 minimal을 보내도(venice-options.ts) 가끔 생각한다. 2026-12-22 보고된 추론은 1x 40회 평균 225·최대 1,511토큰,
 *   2x·4x 각 8회 최대 985·1,092토큰이고 빈 답변·잘림은 없었다. 최대의 약 2배를 연다.
 */
const HIDDEN_REASONING: Record<string, number> = {
  "claude-opus-5-5": 2500,
  "gemini-3-1-pro-preview": 8000,
  "gemini-4-hydrogen": 6000,
  "gemini-helium": 3000,
};
/**
 * 생각 수준을 켰을 때 더하는 추론 여유분 (생각 단계 보통 = medium, 깊음 = high). 생각 추가 차감도 이 값까지만 센다.
 * 2026-10-30 2x 실측(각 8회) 보고된 추론 최대: DeepSeek V4 Pro 보통 1,106·깊음 4,961(8회 중 2회가 4,000을 넘음), GLM 5.2 보통 157·깊음 182.
 */
const THINKING_RESERVE: Record<ThinkingLevel, number> = { none: 0, low: 2000, medium: 2000, high: 6000 };

/** 모델 계열의 한국어 1글자당 출력 토큰 */
export function tokensPerChar(modelId: string) {
  return TOKENS_PER_CHAR.find(([pattern]) => pattern.test(modelId))?.[1] ?? DEFAULT_TOKENS_PER_CHAR;
}

/** 프롬프트에 지시할 본문 글자 수 (상태 태그 제외, 공백 포함, 50자 단위). 예: Gemini 3.8 Flash 1x 1,700자, Claude 1x 1,150자 */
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
 * 답변 출력 상한 = 본문 상한(outputTokenLimit) + 넘침 여유(본문 상한의 25%) + 상태 태그 + 추론 여유분.
 * model.maxOutputTokens(ai_models, Venice 모델 정보의 최대 출력)를 넘지 않는다.
 * thinking: 실제로 보내는 생각 수준(lib/model-output.ts의 veniceThinking, 생각을 지원하지 않는 모델은 none).
 * reserve: 본문 밖에 더 열어 둘 토큰(고정 상태창 태그, lib/ai/status-window-budget.ts). 추가 차감에 세지 않는다.
 */
export function replyMaxTokens(opts: {
  model: { id: string; maxOutputTokens?: number };
  multiplier: number;
  thinking: ThinkingLevel;
  reserve?: number;
}): number {
  const body = outputTokenLimit(opts.model.id, opts.multiplier);
  const reserve = Math.max(0, Math.ceil(opts.reserve ?? 0));
  const tokens = Math.ceil(body * (1 + OVERRUN_SHARE)) + STATUS_TOKENS + reasoningReserve(opts.model.id, opts.thinking) + reserve;
  return opts.model.maxOutputTokens ? Math.min(tokens, opts.model.maxOutputTokens) : tokens;
}
