import { reasoningReserve, STATUS_TOKENS, tokensPerChar } from "@/lib/ai/reply-budget";
import {
  AUTO_IMAGE_DISCOUNT,
  FREE_MEMORY_LIMIT,
  LENGTH_UNIT_RATE,
  LOREBOOK_EXTRA_COST,
  LOREBOOK_FREE_ENTRIES,
  MEMORY_CHUNKS_BASE,
  MEMORY_CHUNKS_STEP_COST,
  OUTPUT_MULTIPLIERS,
  OUTPUT_TOKEN_UNIT,
  THINKING_BASE_TOKENS,
  THINKING_EFFORTS,
  USER_NOTE_EXTEND_COST,
  type OutputMultiplier,
  type ThinkingEffort,
} from "@/lib/config";
import {
  outputBaseTokens,
  outputTokenLimit,
  outputTokenPrice,
  thinkingSupported,
  thinkingTokenPrice,
  veniceThinking,
} from "@/lib/model-output";

/*
 * 메시지 1회·장면 이미지 자동 생성 차감액 계산 (서버·클라이언트 공용, 순수 함수).
 * 보내기 전에 기본(모델) + 유저노트 확장 + 세부기억 확장 + 로어북 확장(실제 적용분)을 받고,
 * 답변이 끝난 뒤 실제 토큰 수로 출력·생각 추가 차감(replyExtraCharge, 투킷식 2026-10-30)을 받는다.
 * 무제한 이용권은 스탠다드 모델의 기본 차감만, 출석한 날의 무료 답변은 정해진 모델의 기본 차감만 없앤다.
 */

/** 차감 계산에 쓰는 모델 정보 (ai_models 행·화면 모델 정보를 그대로 넘겨도 된다) */
export type PricedModel = { id: string; cost: number; supportsReasoning?: boolean };

export type PricingInput = {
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
  /** 이번 답변에 실제로 적용된 로어북 항목 수 (무료 개수를 넘는 만큼 추가 차감) */
  lorebookApplied?: number;
};

export function lorebookExtraCost(applied: number) {
  return Math.max(0, applied - LOREBOOK_FREE_ENTRIES) * LOREBOOK_EXTRA_COST;
}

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
 * @deprecated 2026-10-29까지의 글자 기준 답변 길이 추가 차감(넘친 본문 100자당 모델 가격의 5%). 채팅은 토큰 기준(replyExtraCharge)으로 바뀌었고,
 * 상점 모델표(components/points/model-cost-table.tsx)만 아직 이 값을 보여 준다. 그쪽을 outputTokenPrice로 옮기면 지운다.
 */
export function lengthUnitCost(modelCost: number) {
  return modelCost > 0 ? Math.max(1, Math.round(modelCost * LENGTH_UNIT_RATE)) : 0;
}

/** 생각 추가 차감을 받는 단계: 생각을 지원하는 모델에서 보통·깊음을 골랐을 때 */
export function thinkingBilled(model: PricedModel, thinking: ThinkingEffort) {
  return thinking !== "low" && thinkingSupported(model);
}

/** 넘친 토큰을 OUTPUT_TOKEN_UNIT(100)개 구간으로 (기본 포함분 이하면 0, 1토큰만 넘어도 1구간) */
function unitsOver(tokens: number, included: number) {
  return Math.ceil(Math.max(0, tokens - included) / OUTPUT_TOKEN_UNIT);
}

/** 이 생각 단계에서 생각 추가 차감을 셀 추론 토큰 상한 (출력 상한에 남겨 둔 추론 여유분, lib/ai/reply-budget.ts) */
function thinkingCap(model: PricedModel, thinking: ThinkingEffort) {
  return reasoningReserve(model.id, veniceThinking(thinking, model));
}

/**
 * 이번 답변의 토큰 수. 모델 사용량이 있으면 그 값(본문 = 출력 − 추론), 없으면(사용자가 멈춤 등) 본문 글자 수로 추정하고 추론은 0으로 본다.
 * 사용량의 본문 토큰은 '본문 글자 수 × 글자당 토큰 + 상태 태그'를 넘겨 세지 않는다. Venice가 추론을 0으로 보고하는 모델(Claude Opus 5.5의
 * 끌 수 없는 숨은 추론 등)에서 보이지 않는 출력이 본문으로 과금되지 않게 한다.
 */
export function replyTokens(modelId: string, chars: number, usage?: { outputTokens: number; reasoningTokens: number }) {
  const estimate = Math.ceil(chars * tokensPerChar(modelId));
  if (usage) {
    const visible = Math.max(0, usage.outputTokens - usage.reasoningTokens);
    return { outputTokens: Math.min(visible, estimate + STATUS_TOKENS), reasoningTokens: Math.max(0, usage.reasoningTokens), estimated: false };
  }
  return { outputTokens: estimate, reasoningTokens: 0, estimated: true };
}

/**
 * 답변 뒤 추가 차감 (투킷식, 2026-10-30). 모델 정가 기준이라 무제한 이용권으로 기본이 면제돼도 붙는다. 무료 모델은 0.
 * - 출력: 보이는 본문 출력 토큰(배수의 상한까지만 센다)이 모델 기본 출력 토큰을 넘은 100토큰 구간마다 outputTokenPrice.
 * - 생각: 생각 보통·깊음이고 생각을 지원하는 모델일 때만, 추론 토큰(추론 여유분까지만 센다)이 200을 넘은 100토큰 구간마다 thinkingTokenPrice.
 * 출력 상한·제한 시간에 잘린 답변은 받지 않는다.
 */
export function replyExtraCharge(input: {
  model: PricedModel;
  multiplier: number;
  thinking: ThinkingEffort;
  /** 보이는 본문 출력 토큰 (replyTokens) */
  outputTokens: number;
  reasoningTokens: number;
  truncated?: boolean;
}) {
  const { model } = input;
  const base = outputBaseTokens(model.id);
  const outputTokens = Math.min(Math.max(0, input.outputTokens), outputTokenLimit(model.id, input.multiplier));
  const reasoningTokens = thinkingBilled(model, input.thinking) ? Math.min(Math.max(0, input.reasoningTokens), thinkingCap(model, input.thinking)) : 0;
  if (input.truncated) return { outputTokens, reasoningTokens, outputUnits: 0, output: 0, thinkingUnits: 0, thinking: 0, drips: 0 };
  const outputUnits = unitsOver(outputTokens, base);
  const thinkingUnits = unitsOver(reasoningTokens, THINKING_BASE_TOKENS);
  const output = outputUnits * outputTokenPrice(model.cost);
  const thinking = thinkingUnits * thinkingTokenPrice(model);
  return { outputTokens, reasoningTokens, outputUnits, output, thinkingUnits, thinking, drips: output + thinking };
}

/** 이 배수·생각 단계에서 받을 수 있는 가장 큰 추가 차감 (보내기 전에 보여 주는 '최대'). 출력은 상한, 생각은 추론 여유분까지 다 쓴 경우다 */
export function replyExtraMax(model: PricedModel, multiplier: number, thinking: ThinkingEffort) {
  const output = unitsOver(outputTokenLimit(model.id, multiplier), outputBaseTokens(model.id)) * outputTokenPrice(model.cost);
  const thinkingMax = thinkingBilled(model, thinking) ? unitsOver(thinkingCap(model, thinking), THINKING_BASE_TOKENS) * thinkingTokenPrice(model) : 0;
  return { output, thinking: thinkingMax, total: output + thinkingMax };
}

/**
 * 기본 차감을 내고 남는 드립(budget)으로 받을 수 있는 가장 큰 출력량·생각. 요청한 값의 '최대'를 낼 수 없으면 배수부터 낮추고,
 * 1x로도 모자라면 생각 단계를 한 단계씩 낮춘다. 추가 차감이 없는 1x·빠름은 늘 고를 수 있다.
 */
export function affordableOutput(
  model: PricedModel,
  requested: { multiplier: OutputMultiplier; thinking: ThinkingEffort },
  budget: number,
): { multiplier: OutputMultiplier; thinking: ThinkingEffort } {
  const efforts = THINKING_EFFORTS.map((t) => t.value).filter((_, i, all) => i <= all.indexOf(requested.thinking)).reverse();
  const multipliers = requested.multiplier < 1
    ? [requested.multiplier]
    : OUTPUT_MULTIPLIERS.filter((m) => m >= 1 && m <= requested.multiplier).reverse();
  for (const thinking of efforts) {
    for (const multiplier of multipliers) {
      if (replyExtraMax(model, multiplier, thinking).total <= Math.max(0, budget)) return { multiplier, thinking };
    }
  }
  return { multiplier: requested.multiplier < 1 ? requested.multiplier : 1, thinking: THINKING_EFFORTS[0].value };
}

export function messageCost(input: PricingInput) {
  const coveredByPass = input.unlimitedPass && input.model.tier === "standard";
  const freeReply = !!input.freeReply && !coveredByPass && input.model.cost > 0;
  const base = coveredByPass || freeReply ? 0 : input.model.cost;
  const note = input.noteExtended ? USER_NOTE_EXTEND_COST : 0;
  const memory = memoryExtraCost(input.memoryChunks);
  const lorebook = lorebookExtraCost(input.lorebookApplied ?? 0);
  const extra = replyExtraMax(input.model, input.multiplier, input.thinking);
  return {
    base,
    note,
    memory,
    lorebook,
    /** 보내기 전에 받는 몫 */
    total: base + note + memory + lorebook,
    /** 답변이 끝난 뒤 더 받을 수 있는 출력·생각 추가 차감의 최대 */
    extraMax: extra.total,
    outputMax: extra.output,
    thinkingMax: extra.thinking,
    /** 기본을 넘친 출력 100토큰당 추가 차감 */
    outputUnit: outputTokenPrice(input.model.cost),
    /** 기본(200)을 넘친 생각 100토큰당 추가 차감 (생각 추가 차감을 받지 않는 단계·모델이면 0) */
    thinkingUnit: thinkingBilled(input.model, input.thinking) ? thinkingTokenPrice(input.model) : 0,
    coveredByPass,
    /** 출석 무료 답변으로 기본 차감을 없앴다 */
    freeReply,
  };
}
