import { STATUS_TOKENS, tokensPerChar } from "@/lib/ai/reply-budget";
import {
  AUTO_IMAGE_DISCOUNT,
  FREE_MEMORY_LIMIT,
  MEMORY_CHUNKS_BASE,
  MEMORY_CHUNKS_MAX,
  MEMORY_CHUNKS_STEP_COST,
  OUTPUT_MULTIPLIERS,
  USER_NOTE_EXTEND_COST,
  type ThinkingEffort,
} from "@/lib/config";
import { lengthPrice, thinkingPrice } from "@/lib/model-output";

/*
 * 메시지 1회·장면 이미지 자동 생성 차감액 계산 (서버·클라이언트 공용, 순수 함수).
 * 정액제(2026-12-22): 모델 + 출력량 배수 + 생각 + 유저노트 확장 + 세부기억 확장을 보내기 전에 한 번 받고, 답변 뒤에는 더 받지 않는다.
 * 화면이 보여 주는 값과 서버가 차감하는 값이 모두 messageCost().total이다. 답변을 만든 뒤에야 알 수 있는 값(답변 길이·적용된 로어북 수)은 넣지 않는다.
 * 무제한 이용권은 스탠다드 모델의 기본 차감만, 출석한 날의 무료 답변은 정해진 모델의 기본 차감만 없앤다.
 */

/** 차감 계산에 쓰는 모델 정보 (ai_models 행·화면 모델 정보를 그대로 넘겨도 된다) */
export type PricedModel = { id: string; cost: number; supportsReasoning?: boolean };

export type PricingInput = {
  adminTest?: boolean;
  model: PricedModel & { tier: string };
  /** 출력량 배수 (lib/model-output.ts의 chatOutputSettings) */
  multiplier: number;
  /** 생각 단계 */
  thinking: ThinkingEffort;
  unlimitedPass: boolean;
  noteExtended: boolean;
  /** 세부기억을 켰을 때 불러올 조각 수 (0 = 꺼짐) */
  memoryChunks: number;
  /** 출석한 날의 무료 답변을 쓴다 (lib/free-replies.ts). 이용권이 이미 기본 차감을 없애면 쓰지 않는다 */
  freeReply?: boolean;
};

export function memoryExtraCost(chunks: number) {
  if (chunks <= MEMORY_CHUNKS_BASE) return 0;
  return Math.ceil((chunks - MEMORY_CHUNKS_BASE) / 5) * MEMORY_CHUNKS_STEP_COST;
}

/** 이번 답변에 함께 보낼 최근 대화 수: 무료(cost 0) 모델은 기억 범위를 FREE_MEMORY_LIMIT까지만 쓴다 */
export function memoryLimitFor(model: { cost: number }, requested: number) {
  return model.cost === 0 ? Math.min(requested, FREE_MEMORY_LIMIT) : requested;
}

/** 장면 이미지 자동 생성 가격: 정가에서 자동 생성 할인을 뺀 값 (화면 표시와 차감이 같이 쓴다) */
export function autoImageCost(cost: number) {
  return Math.max(0, Math.round(cost * (1 - AUTO_IMAGE_DISCOUNT)));
}

/**
 * 이번 답변의 토큰 수. 모델 사용량이 있으면 그 값(본문 = 출력 − 추론), 없으면(사용자가 멈춤 등) 본문 글자 수로 추정하고 추론은 0으로 본다.
 * 영수증에 남기는 참고 값이고 요금에는 쓰지 않는다. 사용량의 본문 토큰은 '본문 글자 수 × 글자당 토큰 + 상태 태그'를 넘겨 세지 않는다.
 * Venice가 추론을 0으로 보고하는 모델(Claude Opus 5.5의 끌 수 없는 숨은 추론 등)의 보이지 않는 출력이 본문으로 보이지 않게 한다.
 */
export function replyTokens(modelId: string, chars: number, usage?: { outputTokens: number; reasoningTokens: number }) {
  const estimate = Math.ceil(chars * tokensPerChar(modelId));
  if (usage) {
    const visible = Math.max(0, usage.outputTokens - usage.reasoningTokens);
    return { outputTokens: Math.min(visible, estimate + STATUS_TOKENS), reasoningTokens: Math.max(0, usage.reasoningTokens), estimated: false };
  }
  return { outputTokens: estimate, reasoningTokens: 0, estimated: true };
}

export type MessageCost = ReturnType<typeof messageCost>;

export function messageCost(input: PricingInput) {
  if (input.adminTest) return { base: 0, length: 0, thinking: 0, note: 0, memory: 0, total: 0, coveredByPass: false, freeReply: false };
  const coveredByPass = input.unlimitedPass && input.model.tier === "standard";
  const freeReply = !!input.freeReply && !coveredByPass && input.model.cost > 0;
  const base = coveredByPass || freeReply ? 0 : input.model.cost;
  // 길이·생각은 모델 정가 기준이라 무제한 이용권이나 출석 무료 답변으로 기본이 면제돼도 붙는다.
  const length = lengthPrice(input.model, input.multiplier);
  const thinking = thinkingPrice(input.model, input.thinking);
  const note = input.noteExtended ? USER_NOTE_EXTEND_COST : 0;
  const memory = memoryExtraCost(input.memoryChunks);
  return {
    base,
    /** 1배를 넘는 출력량의 고정가 */
    length,
    /** 생각 보통·깊음의 고정가 */
    thinking,
    note,
    memory,
    /** 메시지 1회에 받는 전부 */
    total: base + length + thinking + note + memory,
    coveredByPass,
    /** 출석 무료 답변으로 기본 차감을 없앴다 */
    freeReply,
  };
}

/** 이 모델로 메시지를 한 번 보낼 때 나갈 수 있는 가장 큰 값: 가장 긴 답변·깊은 생각·유저노트 확장·세부기억 최대 */
export function maxMessageCost(model: PricingInput["model"]) {
  return messageCost({
    model, multiplier: Math.max(...OUTPUT_MULTIPLIERS), thinking: "high",
    unlimitedPass: false, noteExtended: true, memoryChunks: MEMORY_CHUNKS_MAX,
  }).total;
}
