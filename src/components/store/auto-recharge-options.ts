/** 자동 충전 기준 잔액 선택지 (드립) */
export const AUTO_RECHARGE_THRESHOLDS = [500, 1000, 3000] as const;

/** 자동 충전은 이 간격 안에 다시 결제하지 않는다 (답변이 연달아 끝나도 한 번만) */
export const AUTO_RECHARGE_INTERVAL_MS = 60_000;

/** 자동 충전 결제가 이만큼 연속 실패하면 끈다 */
export const AUTO_RECHARGE_MAX_FAILS = 3;
