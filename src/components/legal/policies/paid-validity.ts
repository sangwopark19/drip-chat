import { PAID_POINT_VALID_YEARS } from "@/lib/config";
import { effectiveDateLabel, OVERHAUL_EFFECTIVE_DATE } from "./types";

/*
 * 결제 화면에 보여 주는 유료 크라운 유효기간.
 * 이용약관 부칙은 시행일 전에 충전한 유료 크라운을 시행일에 충전한 것으로 본다.
 * 그래서 시행일 전에 충전하면 유효기간은 "충전한 날부터 1년"이 아니라 "시행일부터 1년"이다.
 */

/** 시행일 전에 충전한 유료 크라운의 유효기간이 끝나는 날 (YYYY-MM-DD) */
export function legacyPaidPointExpiry(effectiveDate = OVERHAUL_EFFECTIVE_DATE) {
  const [y, m, d] = effectiveDate.split("-");
  return `${Number(y) + PAID_POINT_VALID_YEARS}-${m}-${d}`;
}

/**
 * 오늘(한국 시각, YYYY-MM-DD) 충전하는 유료 크라운의 유효기간.
 * 시행일 당일 충전분은 "충전한 날부터 1년"과 "시행일부터 1년"이 같은 날이라 어느 쪽으로 보여 줘도 맞다.
 * long은 "…쓸 수 있어요" 앞에, short는 상품 설명의 "유효기간: …"에 넣는다.
 */
export function paidPointValidity(today: string, effectiveDate = OVERHAUL_EFFECTIVE_DATE) {
  if (today < effectiveDate) {
    const until = `${effectiveDateLabel(legacyPaidPointExpiry(effectiveDate))}까지`;
    return { long: until, short: until };
  }
  return { long: `충전한 날부터 ${PAID_POINT_VALID_YEARS}년 동안`, short: `충전일부터 ${PAID_POINT_VALID_YEARS}년` };
}

/** 시행일 전 충전분의 경과 규정 안내. 시행일 전후 모두 맞는 문장이라 날짜를 비교하지 않는다. */
export function legacyPaidPointNote(pointName: string, effectiveDate = OVERHAUL_EFFECTIVE_DATE) {
  const from = effectiveDateLabel(effectiveDate);
  return `${from} 전에 충전한 ${pointName}은 ${from}에 충전한 것으로 보고 유효기간과 환불을 신청할 수 있는 기간을 계산해요(유효기간은 ${effectiveDateLabel(legacyPaidPointExpiry(effectiveDate))}까지).`;
}
