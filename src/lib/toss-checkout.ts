import "server-only";
import { createHmac } from "node:crypto";
import type { Order } from "@/db/schema";
import { easyMethodOf, TOSS_EASY_CODE } from "@/lib/pay-methods";
import { tossLiveConfig, tossReviewConfig } from "@/lib/toss-review";

export type TossCheckout = {
  orderId: string;
  amount: number;
  orderName: string;
  clientKey: string;
  customerKey: string;
  /** 카카오페이처럼 바로 열 간편결제 코드. 없으면 토스 통합 결제창 */
  easyPay?: string;
};

/** 결제창에 넘길 값. 주문에 적힌 결제 환경의 키만 쓰고, 그 환경의 키가 없으면 열지 않는다. */
export function tossCheckout(order: Order, userId: string): TossCheckout | null {
  const config = order.provider === "toss" ? tossLiveConfig() : order.provider === "toss_test" ? tossReviewConfig() : null;
  if (!config) return null;
  const easy = easyMethodOf(order.method);
  const easyPay = easy ? TOSS_EASY_CODE[easy] : undefined;
  // KPN에만 연결한 수단을 토스 카드 결제로 잘못 열지 않는다.
  if (easy && !easyPay) return null;
  return {
    orderId: order.id,
    amount: order.amount,
    orderName: order.orderName,
    clientKey: config.clientKey,
    customerKey: "cus_" + createHmac("sha256", config.secretKey).update(userId).digest("hex").slice(0, 40),
    ...(easyPay && { easyPay }),
  };
}
