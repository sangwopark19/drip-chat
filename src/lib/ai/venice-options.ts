import { createHash } from "node:crypto";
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
 * - Gemini 4 Carbon·Hydrogen(2026-12-07, 출력 상한 6,000·'보통' 1,700자 지시): 생각 끄기를 보내면 Carbon은 12회 중 4회, Hydrogen은 4회 모두
 *   출력 상한을 전부 추론에 쓰고 빈 답변으로 끝났다(102~122초). low를 보내면 Carbon은 16회 모두 추론 0(출력 평균 1,202토큰),
 *   Hydrogen은 추론이 평균 2,284토큰(465~3,693) 나오고 답변은 정상이었다(Hydrogen의 추론 여유분은 reply-budget.ts). minimal은 low보다
 *   줄지 않았고 none은 요청 오류다.
 * - Gemini 4 Argon: Google이 2026-12-15에 Argon을 끝내고 Carbon으로 잇는다. 그 뒤 같은 ID가 Carbon처럼 움직여도 빈 답변이 나오지 않게
 *   low를 보낸다. 지금 Argon은 생각 끄기 6회·low 4회 모두 추론 0으로 같았다(2026-12-07).
 * - Gemini Helium(2026-12-22): 생각 수준이 minimal~xhigh이고 끄기(none)가 없다. low는 16회에 추론이 평균 772토큰(최대 2,117), minimal은 40회에
 *   평균 225토큰(최대 1,511)이었다. minimal의 답변이 조금 더 길고(중앙값 1,836자, low 1,700자) 빈 답변·잘림은 둘 다 없어 minimal을 보낸다.
 * Venice 모델 정보로는 가릴 수 없다. Qwen 3.7 Plus·3.8 Flash도 똑같이 '생각 수준 조절 미지원'(supportsReasoningEffort: false)이지만
 * 생각 끄기가 듣고, low를 보내면 오히려 생각을 켠다(3.7 Plus는 출력 상한 1,200을 모두 추론에 써서 빈 답변).
 */
const THINKING_ALWAYS_ON = new Set([
  "gemini-3-8-flash",
  "gemini-3-6-flash",
  "gemini-4-argon",
  "gemini-4-carbon",
  "gemini-4-hydrogen",
  "gemini-helium",
  "z-ai-glm-5-3-flash",
  "abliteration-abliterated-model-large-v2",
  "claude-opus-5-5",
]);
/** 위 모델 중 low 대신 보낼 가장 낮은 생각 수준. minimal이 low보다 추론을 줄인 모델만 넣는다(Gemini 4 Hydrogen은 줄지 않았다). */
const LOWEST_EFFORT: Record<string, "minimal"> = { "gemini-helium": "minimal" };

/** 생각 설정에 쓰는 모델 정보. ai_models 행을 그대로 넘겨도 된다. supportsReasoning을 모르면 추론 모델로 본다. */
export type VeniceModelInfo = { id: string; supportsReasoning?: boolean };

/**
 * 같은 대화방의 요청을 한 서버로 모으는 고정 값(prompt_cache_key). 앞 대화를 다시 읽는 할인은 직전 요청을 받은 서버에서만 나온다.
 * 보내지 않으면 Venice가 첫 사용자 메시지로 서버를 고르고 공급자에는 계정 공통 값을 넘겨, 방이 여럿이거나 창이 밀리면 흩어진다.
 * 방 번호는 그대로 내보내지 않고 되돌릴 수 없는 값으로 바꾼다. https://docs.venice.ai/guides/features/prompt-caching
 */
export function roomCacheKey(roomId: string) {
  return createHash("sha256").update(`areun:room:${roomId}`).digest("hex").slice(0, 32);
}

/**
 * Venice 전용 옵션. Venice 기본 시스템 프롬프트를 끄지 않으면 캐릭터 설정과 충돌한다.
 * https://docs.venice.ai/api-reference/endpoint/chat/completions
 * cacheKey: 이어지는 대화면 roomCacheKey(방 번호). 한 번만 쓰는 보조 작업은 넘기지 않는다.
 * model: 요청할 모델. 모르면 null(추론 모델로 보고 생각을 끈다). 생각을 끌 수 없는 모델을 가려야 하므로 필수로 둔다.
 */
export function veniceOptions(opts: { thinking?: ThinkingLevel; model: VeniceModelInfo | null; cacheKey?: string }) {
  const thinkingOff = !opts.thinking || opts.thinking === "none";
  // 추론 지원 여부를 모르는 모델(보조 작업)은 항상 생각을 끈다.
  // 끄지 않으면 추론 토큰이 출력 한도를 다 써서 빈 답이 올 수 있다.
  const canReason = opts.model?.supportsReasoning ?? true;
  const alwaysOn = canReason && thinkingOff && THINKING_ALWAYS_ON.has(opts.model?.id ?? "");
  const effort = alwaysOn ? (LOWEST_EFFORT[opts.model?.id ?? ""] ?? "low") : opts.model?.supportsReasoning && !thinkingOff ? opts.thinking : undefined;
  return {
    venice: {
      venice_parameters: {
        include_venice_system_prompt: false,
        enable_web_search: "off",
        strip_thinking_response: true,
        ...(canReason && thinkingOff && !alwaysOn ? { disable_thinking: true } : {}),
      },
      ...(effort ? { reasoningEffort: effort } : {}),
      ...(opts.cacheKey ? { prompt_cache_key: opts.cacheKey } : {}),
    },
  };
}
