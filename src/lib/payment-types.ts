/** 주문에 기록되는 결제 환경. 조회 시 현재 환경 변수로 과거 주문을 재분류하지 않는다. */
export const TEST_ORDER_PROVIDERS = ["mock", "firstpay_test", "toss_test"] as const;
export type PaymentProvider = "firstpay" | "toss" | "mock" | "none";

export function countsAsRealPayment(provider: string) {
  if (provider === "mock") return process.env.NODE_ENV !== "production";
  return !(TEST_ORDER_PROVIDERS as readonly string[]).includes(provider);
}
