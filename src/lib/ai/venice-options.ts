import type { ThinkingLevel } from "@/lib/config";

/*
 * Venice 요청 옵션(생각 설정 포함). 테스트에서 불러오도록 server-only 모듈(provider.ts)과 분리한다.
 */

/** 모델의 Venice 생각 정보. ai_models 행을 그대로 넘겨도 된다. */
export type ReasoningSupport = {
  supportsReasoning: boolean;
  /** Venice가 받는 생각 수준(reasoning_effort) 목록. null이면 아직 동기화하지 않은 모델이다. */
  reasoningEffortOptions: string[] | null;
};

/** Venice reasoning_effort 값을 낮은 순으로 (none 제외) */
const EFFORT_ORDER = ["minimal", "low", "medium", "high", "xhigh", "max"];

/**
 * '생각 끄기' 대신 보낼 가장 낮은 생각 수준. 생각을 끌 수 있거나 알 수 없으면 undefined(disable_thinking을 보낸다).
 * Venice 모델 정보의 생각 수준 목록에 'none'이 없으면 생각을 끌 수 없다. 이런 모델은 disable_thinking을
 * 무시하거나(Gemini 3.8 Flash: 숨은 추론이 출력 상한을 다 써서 답변이 잘림) 400으로 거부한다(GLM 5.3 Flash).
 * 실측(2026-10-21)에서 두 모델 모두 low로 보내면 숨은 추론 없이(GLM은 보고된 추론 100토큰 안팎) 답했다.
 * 목록이 있으면 그중 가장 낮은 수준을, 생각 수준 조절을 지원하지 않아 목록이 비어 있으면 low를 보낸다.
 */
export function lowestEffort(model?: ReasoningSupport | null): string | undefined {
  const options = model?.reasoningEffortOptions;
  if (!model?.supportsReasoning || !options || options.includes("none")) return undefined;
  return EFFORT_ORDER.find((effort) => options.includes(effort)) ?? "low";
}

/**
 * Venice 전용 옵션. Venice 기본 시스템 프롬프트를 끄지 않으면 캐릭터 설정과 충돌한다.
 * https://docs.venice.ai/api-reference/endpoint/chat/completions
 * model: 모델의 Venice 생각 정보(ai_models 행). ai_models에 없는 보조 작업 모델처럼 모르면 null을 넘기고, 이때는 추론 모델로 보고 생각을 끈다.
 * 빠뜨리면 생각을 끌 수 없는 모델에도 disable_thinking이 나가므로 필수로 둔다.
 */
export function veniceOptions(opts: { thinking?: ThinkingLevel; model: ReasoningSupport | null }) {
  const thinkingOff = !opts.thinking || opts.thinking === "none";
  // 추론 지원 여부를 모르는 모델(보조 작업)은 항상 생각을 끈다.
  // 끄지 않으면 추론 토큰이 출력 한도를 다 써서 빈 답이 올 수 있다.
  const canReason = opts.model?.supportsReasoning ?? true;
  const effort = thinkingOff ? lowestEffort(opts.model) : opts.model?.supportsReasoning ? opts.thinking : undefined;
  return {
    venice: {
      venice_parameters: {
        include_venice_system_prompt: false,
        enable_web_search: "off",
        strip_thinking_response: true,
        ...(canReason && thinkingOff && !effort ? { disable_thinking: true } : {}),
      },
      ...(effort ? { reasoningEffort: effort } : {}),
    },
  };
}
