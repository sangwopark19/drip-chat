import type { ThinkingLevel } from "@/lib/config";

/*
 * Venice 요청 옵션(생각 설정 포함). 테스트에서 불러오도록 server-only 모듈(provider.ts)과 분리한다.
 */

/**
 * Venice가 '생각 끄기'(disable_thinking)를 듣지 않아 대신 생각 수준 low를 보내는 모델. 실측(2026-10-21, 출력 상한 1,200):
 * - Gemini 3.8·3.6 Flash: 생각 끄기를 무시해 숨은 추론이 답변당 평균 2,235·1,416토큰 나왔다(3.8은 10회 중 9회 잘림). low는 대개 0이었다.
 * - GLM 5.3 Flash: 생각 끄기를 400으로 거부한다("thinking-only model"). low는 보고된 추론 20토큰 안팎.
 * - Abliterated Large V2(GLM-5.3 기반): 생각 끄기에도 추론 157토큰, low는 0.
 * - Claude Opus 5.5(적응형 생각, 생각 수준 low~max): 생각 끄기를 보내면 숨은 출력이 답변마다 평균 1,394토큰(최대 2,777) 청구되고
 *   reasoning_tokens는 0으로 왔다. low는 평균 71토큰이고 답변 길이는 같았다(2026-10-26 '보통' 2,000자 지시, 각 6회).
 * Venice 모델 정보로는 가릴 수 없다. Qwen 3.7 Plus·3.8 Flash도 똑같이 '생각 수준 조절 미지원'(supportsReasoningEffort: false)이지만
 * 생각 끄기가 듣고, low를 보내면 오히려 생각을 켠다(3.7 Plus는 출력 상한 1,200을 모두 추론에 써서 빈 답변).
 */
const THINKING_ALWAYS_ON = new Set([
  "gemini-3-8-flash",
  "gemini-3-6-flash",
  "z-ai-glm-5-3-flash",
  "abliteration-abliterated-model-large-v2",
  "claude-opus-5-5",
]);

/** 생각 설정에 쓰는 모델 정보. ai_models 행을 그대로 넘겨도 된다. supportsReasoning을 모르면 추론 모델로 본다. */
export type VeniceModelInfo = { id: string; supportsReasoning?: boolean };

/**
 * Venice 전용 옵션. Venice 기본 시스템 프롬프트를 끄지 않으면 캐릭터 설정과 충돌한다.
 * https://docs.venice.ai/api-reference/endpoint/chat/completions
 * model: 요청할 모델. 모르면 null(추론 모델로 보고 생각을 끈다). 생각을 끌 수 없는 모델을 가려야 하므로 필수로 둔다.
 */
export function veniceOptions(opts: { thinking?: ThinkingLevel; model: VeniceModelInfo | null }) {
  const thinkingOff = !opts.thinking || opts.thinking === "none";
  // 추론 지원 여부를 모르는 모델(보조 작업)은 항상 생각을 끈다.
  // 끄지 않으면 추론 토큰이 출력 한도를 다 써서 빈 답이 올 수 있다.
  const canReason = opts.model?.supportsReasoning ?? true;
  const alwaysOn = canReason && thinkingOff && THINKING_ALWAYS_ON.has(opts.model?.id ?? "");
  const effort = alwaysOn ? "low" : opts.model?.supportsReasoning && !thinkingOff ? opts.thinking : undefined;
  return {
    venice: {
      venice_parameters: {
        include_venice_system_prompt: false,
        enable_web_search: "off",
        strip_thinking_response: true,
        ...(canReason && thinkingOff && !alwaysOn ? { disable_thinking: true } : {}),
      },
      ...(effort ? { reasoningEffort: effort } : {}),
    },
  };
}
