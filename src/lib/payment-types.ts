/** 주문에 기록되는 결제 환경. 조회 시 현재 환경 변수로 과거 주문을 재분류하지 않는다. */
export const REAL_WEB_PROVIDERS = ["firstpay", "toss"] as const;
export const REAL_ORDER_PROVIDERS = [...REAL_WEB_PROVIDERS, "apple", "play"] as const;
export const WEB_ORDER_PROVIDERS = [...REAL_WEB_PROVIDERS, "firstpay_test", "toss_test", "mock"] as const;
export const TEST_ORDER_PROVIDERS = ["mock", "firstpay_test", "toss_test", "apple_test", "play_test"] as const;
export type PaymentProvider = "firstpay" | "toss" | "mock" | "none";

export function countsAsRealPayment(provider: string) {
  if (provider === "mock") return process.env.NODE_ENV !== "production";
  return REAL_ORDER_PROVIDERS.some(p => p === provider);
}
