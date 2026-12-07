export class RefundError extends Error {}

/** 결제 7일 뒤 남은 유료 크라운을 환불할 때 빼는 수수료(환불할 금액 대비). 이용약관 '청약철회와 환불'과 결제 유의사항이 이 값을 쓴다 */
export const REFUND_FEE_RATE = 0.1;
/** 위 수수료의 최소 금액(원) */
export const REFUND_FEE_MIN = 1000;
/** 유효기간이 지난 유료 크라운을 환불할 때 돌려주는 비율(남은 금액 대비, 신유형 상품권 표준약관과 같은 값). 이용약관 '유료 서비스와 크라운'과 결제 유의사항이 이 값을 쓴다 */
export const EXPIRED_REFUND_RATE = 0.9;

export type RefundMode = "withdrawal" | "service_error";

export type RefundTerms = {
  kind: string;
  amount: number;
  refunded: number;
  originalCrowns: number;
  crownsLeft: number;
  bonusLeft: number;
  withinWeek: boolean;
  passStarted: boolean;
  blocked: string | null;
};

export type RefundQuote = { amount: number; fee: number; crowns: number; bonus: number };

export function quoteRefund(terms: RefundTerms, mode: RefundMode, selected: number): RefundQuote | string {
  if (terms.blocked) return terms.blocked;
  const cashLeft = terms.amount - terms.refunded;
  if (cashLeft <= 0) return "이미 전액 환불한 주문이에요.";
  const base = { fee: 0, crowns: terms.crownsLeft, bonus: terms.bonusLeft };
  if (mode === "service_error") return { ...base, amount: cashLeft };
  if (terms.kind === "pass") {
    if (!terms.withinWeek) return "이용권의 일반 청약철회 기간이 지났어요.";
    return { ...base, amount: cashLeft };
  }
  if (!terms.crownsLeft) return "이 주문에 남은 충전 크라운이 없어요.";
  if (!Number.isSafeInteger(selected) || selected < 1 || selected > terms.crownsLeft) return "남은 충전 크라운 범위에서 수량을 입력하세요.";
  const gross = Math.min(cashLeft, Math.floor((terms.amount * selected) / terms.originalCrowns));
  const fee = terms.withinWeek ? 0 : Math.max(REFUND_FEE_MIN, Math.ceil(gross * REFUND_FEE_RATE));
  if (gross <= fee) return "공제 후 돌려드릴 금액이 없어요.";
  return { amount: gross - fee, fee, crowns: selected, bonus: terms.bonusLeft };
}
