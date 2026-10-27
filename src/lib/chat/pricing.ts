import {
  AUTO_IMAGE_DISCOUNT,
  FREE_MEMORY_LIMIT,
  LENGTH_INCLUDED_CHARS,
  LENGTH_UNIT_CHARS,
  LENGTH_UNIT_RATE,
  LOREBOOK_EXTRA_COST,
  LOREBOOK_FREE_ENTRIES,
  MEMORY_CHUNKS_BASE,
  MEMORY_CHUNKS_STEP_COST,
  OUTPUT_LEVELS,
  USER_NOTE_EXTEND_COST,
  type OutputLevel,
} from "@/lib/config";

/*
 * 메시지 1회·장면 이미지 자동 생성 차감액 계산 (서버·클라이언트 공용, 순수 함수).
 * 보내기 전에 기본(모델) + 유저노트 확장 + 세부기억 확장 + 로어북 확장(실제 적용분)을 받고,
 * 답변이 끝난 뒤 실제 본문 글자 수로 답변 길이 추가 차감(lengthCharge)을 받는다.
 * 무제한 이용권은 스탠다드 모델의 기본 차감만 없앤다.
 */

export type PricingInput = {
  model: { cost: number; tier: string };
  outputLevel: number;
  unlimitedPass: boolean;
  noteExtended: boolean;
  /** 세부기억을 켰을 때 불러올 조각 수 (0 = 꺼짐) */
  memoryChunks: number;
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

/** 넘친 본문 100자당 추가 차감: 모델 가격(cost)의 5%를 반올림하되 1드립보다 적게 받지 않는다. 무료 모델은 0 */
export function lengthUnitCost(modelCost: number) {
  return modelCost > 0 ? Math.max(1, Math.round(modelCost * LENGTH_UNIT_RATE)) : 0;
}

/**
 * 답변 길이 추가 차감 (답변이 끝난 뒤 실제 본문 글자 수로). 추가 차감이 있는 단계에서 본문이 기본 포함분(1,500자)을 넘은 만큼을
 * 다 채운 100자마다 받고, 단계의 billedChars까지만 센다. 잘린 답변(출력 상한·제한 시간)은 받지 않는다.
 * 무제한 이용권으로 기본 차감이 면제돼도 정가 기준으로 붙는다.
 */
export function lengthCharge(input: { modelCost: number; outputLevel: number; chars: number; truncated?: boolean }) {
  const level = OUTPUT_LEVELS.find((l) => l.value === input.outputLevel);
  const unit = lengthUnitCost(input.modelCost);
  if (!level || unit === 0 || input.truncated) return { units: 0, drips: 0 };
  const counted = Math.min(input.chars, level.billedChars);
  const units = Math.max(0, Math.floor((counted - LENGTH_INCLUDED_CHARS) / LENGTH_UNIT_CHARS));
  return { units, drips: units * unit };
}

/** 이 단계에서 받을 수 있는 가장 큰 답변 길이 추가 차감 (보내기 전에 보여 주는 '최대') */
export function maxLengthCharge(modelCost: number, outputLevel: number) {
  const level = OUTPUT_LEVELS.find((l) => l.value === outputLevel);
  return level ? lengthCharge({ modelCost, outputLevel, chars: level.billedChars }).drips : 0;
}

/**
 * 기본 차감을 내고 남는 드립(budget)으로 받을 수 있는 가장 긴 단계. 요청한 단계의 '최대'를 낼 수 없으면 낮춘다.
 * 추가 차감이 없는 단계('보통' 이하)는 늘 고를 수 있다.
 */
export function affordableOutputLevel(modelCost: number, requested: OutputLevel, budget: number): OutputLevel {
  const level = OUTPUT_LEVELS.findLast((l) => l.value <= requested && maxLengthCharge(modelCost, l.value) <= Math.max(0, budget));
  return level?.value ?? requested;
}

export function messageCost(input: PricingInput) {
  const coveredByPass = input.unlimitedPass && input.model.tier === "standard";
  const base = coveredByPass ? 0 : input.model.cost;
  const note = input.noteExtended ? USER_NOTE_EXTEND_COST : 0;
  const memory = memoryExtraCost(input.memoryChunks);
  const lorebook = lorebookExtraCost(input.lorebookApplied ?? 0);
  return {
    base,
    note,
    memory,
    lorebook,
    /** 보내기 전에 받는 몫 */
    total: base + note + memory + lorebook,
    /** 답변이 끝난 뒤 더 받을 수 있는 답변 길이 추가 차감의 최대 */
    lengthMax: maxLengthCharge(input.model.cost, input.outputLevel),
    /** 넘친 본문 100자당 추가 차감 */
    lengthUnit: lengthUnitCost(input.model.cost),
    coveredByPass,
  };
}
