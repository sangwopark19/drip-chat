export class RefundError extends Error {}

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
  const fee = terms.withinWeek ? 0 : Math.max(1000, Math.ceil(gross * 0.1));
  if (gross <= fee) return "공제 후 돌려드릴 금액이 없어요.";
  return { amount: gross - fee, fee, crowns: selected, bonus: terms.bonusLeft };
}
