import { PAYOUT_DAYS, PAYOUT_MIN_STARS } from "@/lib/config";

/*
 * 크리에이터 정산(현금화) 계산. 1스타 = 1원.
 * - 원천징수: 사업소득 3%(소득세) + 지방소득세(소득세의 10%). 각각 10원 미만을 버리고, 소득세가 1,000원 미만이면 둘 다 떼지 않는다
 *   (소득세법 86조 소액부징수). 세율·절사는 세무사 확인 전 기준이다.
 * - 지급일: 매월 10일·25일(PAYOUT_DAYS). 지급일 전날까지 신청한 몫을 그날 지급한다.
 */

export const INCOME_TAX_RATE = 0.03;
export const LOCAL_TAX_RATE = 0.1;

const floor10 = (n: number) => Math.floor(n / 10) * 10;

export function payoutWithholding(stars: number) {
  const incomeTax = floor10(stars * INCOME_TAX_RATE);
  if (incomeTax < 1000) return { incomeTax: 0, localTax: 0, total: 0, net: stars };
  const localTax = floor10(incomeTax * LOCAL_TAX_RATE);
  return { incomeTax, localTax, total: incomeTax + localTax, net: stars - incomeTax - localTax };
}

/** 정산 신청 최소액. 활동 중인 파운딩 크리에이터는 면제(1스타부터) */
export function payoutMinimum(foundingActive: boolean) {
  return foundingActive ? 1 : PAYOUT_MIN_STARS;
}

/** now(KST 기준)에 신청하면 지급되는 날 (YYYY-MM-DD). 지급일 당일 신청은 다음 지급일로 넘어간다 */
export function nextPayoutDay(now = new Date()) {
  const kst = new Date(now.getTime() + 9 * 3_600_000);
  const y = kst.getUTCFullYear();
  const m = kst.getUTCMonth();
  const d = kst.getUTCDate();
  const pad = (n: number) => String(n).padStart(2, "0");
  for (const day of PAYOUT_DAYS) if (d < day) return `${y}-${pad(m + 1)}-${pad(day)}`;
  const next = new Date(Date.UTC(y, m + 1, PAYOUT_DAYS[0]));
  return `${next.getUTCFullYear()}-${pad(next.getUTCMonth() + 1)}-${pad(PAYOUT_DAYS[0])}`;
}
