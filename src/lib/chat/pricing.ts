import {
  AUTO_IMAGE_DISCOUNT,
  FREE_MEMORY_LIMIT,
  LOREBOOK_EXTRA_COST,
  LOREBOOK_FREE_ENTRIES,
  MEMORY_CHUNKS_BASE,
  MEMORY_CHUNKS_STEP_COST,
  OUTPUT_LEVELS,
  USER_NOTE_EXTEND_COST,
} from "@/lib/config";

/*
 * 메시지 1회·장면 이미지 자동 생성 차감액 계산 (서버·클라이언트 공용, 순수 함수).
 * 기본(모델) + 답변 길이 추가 + 유저노트 확장 + 세부기억 확장 + 로어북 확장(실제 적용분).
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

/**
 * 답변 길이 추가 차감: 모델 가격(cost) × 단계 비율을 10드립 단위로 반올림하되 단계 최소값보다 적게 받지 않는다.
 * 무료 모델은 받지 않는다. 무제한 이용권으로 기본 차감이 면제돼도 정가 기준으로 붙는다.
 */
export function lengthSurcharge(modelCost: number, outputLevel: number) {
  const level = OUTPUT_LEVELS.find((l) => l.value === outputLevel);
  if (!level || modelCost <= 0 || level.surcharge.rate <= 0) return 0;
  return Math.max(level.surcharge.min, Math.round((modelCost * level.surcharge.rate) / 10) * 10);
}

export function messageCost(input: PricingInput) {
  const coveredByPass = input.unlimitedPass && input.model.tier === "standard";
  const base = coveredByPass ? 0 : input.model.cost;
  const surcharge = lengthSurcharge(input.model.cost, input.outputLevel);
  const note = input.noteExtended ? USER_NOTE_EXTEND_COST : 0;
  const memory = memoryExtraCost(input.memoryChunks);
  const lorebook = lorebookExtraCost(input.lorebookApplied ?? 0);
  return { base, surcharge, note, memory, lorebook, total: base + surcharge + note + memory + lorebook, coveredByPass };
}
