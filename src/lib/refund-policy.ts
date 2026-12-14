import { PAID_POINT_CLAIM_YEARS } from "@/lib/config";

export class RefundError extends Error {}

/** 결제 7일 뒤 남은 유료 크라운을 환불할 때 빼는 수수료(환불할 금액 대비). 이용약관 '청약철회와 환불'과 결제 유의사항이 이 값을 쓴다 */
export const REFUND_FEE_RATE = 0.1;
/** 위 수수료의 최소 금액(원) */
export const REFUND_FEE_MIN = 1000;
/** 유효기간이 지난 유료 크라운을 환불할 때 돌려주는 비율(남은 금액 대비, 신유형 상품권 표준약관과 같은 값). 이용약관 '유료 서비스와 크라운'과 결제 유의사항이 이 값을 쓴다 */
export const EXPIRED_REFUND_RATE = 0.9;

/** 청약철회·환불 신청을 받은 날부터 환불까지의 기한(영업일). 이용약관 '청약철회와 환불'과 결제 유의사항이 이 값을 쓴다 */
export const REFUND_DUE_BUSINESS_DAYS = 3;

const KST_OFFSET_MS = 9 * 3_600_000;

/**
 * 환불 처리 기한: 신청을 받은 다음 날부터 영업일(월~금)을 세어 days번째 날이 끝나는 때(한국 시간).
 * 공휴일은 영업일로 세므로 공휴일이 낀 주에는 실제 기한보다 이르게 나온다(늦게 나오지는 않는다).
 */
export function refundDueAt(requestedAt: Date, days = REFUND_DUE_BUSINESS_DAYS) {
  // 한국 날짜를 UTC 달력으로 옮겨서 센다.
  const day = new Date(+requestedAt + KST_OFFSET_MS);
  day.setUTCHours(0, 0, 0, 0);
  for (let left = days; left > 0; ) {
    day.setUTCDate(day.getUTCDate() + 1);
    const weekday = day.getUTCDay();
    if (weekday !== 0 && weekday !== 6) left--;
  }
  return new Date(+day + 86_400_000 - 1 - KST_OFFSET_MS);
}

/** expired: 유효기간이 지난 유료 크라운(만료분) 환불. 7일 이내 청약철회·일반 환불과 계산이 달라 따로 둔다 */
export type RefundMode = "withdrawal" | "service_error" | "expired";

export type RefundTerms = {
  kind: string;
  amount: number;
  refunded: number;
  originalCrowns: number;
  crownsLeft: number;
  bonusLeft: number;
  /** 결제 7일 이내인지. 회원이 앱에서 낸 환불 신청이 열려 있으면 신청한 때를 기준으로 본다(처리가 늦어져도 수수료가 붙지 않는다) */
  withinWeek: boolean;
  passStarted: boolean;
  blocked: string | null;
  /** 유효기간이 지났지만 환불 신청 기간(충전한 날부터 5년) 안이라 환불할 수 있는 유료 크라운 수 */
  expiredLeft: number;
};

export type RefundQuote = { amount: number; fee: number; crowns: number; bonus: number };

export function quoteRefund(terms: RefundTerms, mode: RefundMode, selected: number): RefundQuote | string {
  if (terms.blocked) return terms.blocked;
  const cashLeft = terms.amount - terms.refunded;
  if (cashLeft <= 0) return "이미 전액 환불한 주문이에요.";
  if (mode === "expired") return quoteExpiredRefund(terms, cashLeft, selected);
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

/**
 * 유효기간이 지난 유료 크라운(만료분) 환불: '결제 금액 × 환불할 유료 크라운 ÷ 그 결제로 충전한 유료 크라운'의 EXPIRED_REFUND_RATE.
 * 7일 이내 여부와 관계없고 최소 수수료도 없다. 1원 미만은 회원에게 유리하게 올려, 돌려주는 금액이 약속한 비율보다 적어지지 않게 한다.
 * 환불할 때 남은 충전 보너스를 회수하는 것은 일반 환불과 같다(이용약관 '청약철회와 환불').
 */
function quoteExpiredRefund(terms: RefundTerms, cashLeft: number, selected: number): RefundQuote | string {
  if (terms.kind !== "charge") return "유효기간이 지난 충전 크라운만 이 기준으로 환불할 수 있어요.";
  if (!terms.expiredLeft) return `이 주문에 환불할 수 있는 만료분이 없어요. 유효기간이 지나지 않았거나 환불 신청 기간(충전한 날부터 ${PAID_POINT_CLAIM_YEARS}년)이 끝났어요.`;
  if (!Number.isSafeInteger(selected) || selected < 1 || selected > terms.expiredLeft) return "만료분 범위에서 수량을 입력하세요.";
  const gross = Math.min(cashLeft, Math.floor((terms.amount * selected) / terms.originalCrowns));
  // 비율을 정수(%)로 바꿔 계산해 부동소수 오차로 1원이 어긋나지 않게 한다.
  const amount = Math.ceil((gross * Math.round(EXPIRED_REFUND_RATE * 100)) / 100);
  if (amount <= 0) return "돌려드릴 금액이 없어요.";
  return { amount, fee: gross - amount, crowns: selected, bonus: terms.bonusLeft };
}
