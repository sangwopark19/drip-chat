import { OVERHAUL_EFFECTIVE_DATE } from "@/components/legal/policies/types";
import { PAID_POINT_CLAIM_YEARS, PAID_POINT_VALID_YEARS } from "@/lib/config";

/*
 * 유료(충전) 크라운 유효기간의 날짜 계산. DB를 쓰지 않아 화면·서버·테스트가 함께 쓴다.
 * 이용약관 '유료 서비스와 크라운':
 * - 충전한 날부터 PAID_POINT_VALID_YEARS년 동안 쓸 수 있다.
 * - 끝나기 전에 요청하면 1년씩 늘리고, 늘린 유효기간은 충전한 날부터 PAID_POINT_CLAIM_YEARS년을 넘지 않는다.
 * - 유효기간이 지난 뒤에도 충전한 날부터 PAID_POINT_CLAIM_YEARS년 안에는 환불을 신청할 수 있다.
 * - 부칙: 시행일(OVERHAUL_EFFECTIVE_DATE) 전에 충전한 분은 시행일에 충전한 것으로 본다.
 * 날짜는 한국 시각으로 세고, "~까지"로 안내한 날이 끝날 때(23:59:59.999)까지 쓸 수 있게 그 순간을 만료 시각으로 둔다.
 */

const KST_OFFSET_MS = 9 * 3_600_000;
const DAY_MS = 86_400_000;

/** 유효기간이 끝나기 며칠 전에 알리는지(약관). 회원이 상점에서 직접 연장할 수 있는 기간도 이때부터다 */
export const PAID_EXPIRY_NOTICE_DAYS = 30;

/** 한국 시각 기준 날짜 (YYYY-MM-DD) */
export function kstDayOf(at: Date) {
  return new Date(at.getTime() + KST_OFFSET_MS).toISOString().slice(0, 10);
}

/** day에 years년을 더한 날. 2월 29일처럼 그 해에 없는 날이면 그 달의 마지막 날(민법 제160조 제3항과 같다) */
export function addYears(day: string, years: number) {
  const [y, m, d] = day.split("-").map(Number);
  const lastDay = new Date(Date.UTC(y + years, m, 0)).getUTCDate();
  return `${y + years}-${String(m).padStart(2, "0")}-${String(Math.min(d, lastDay)).padStart(2, "0")}`;
}

/** 그 날(한국 시각)이 끝나는 순간 */
export function endOfKstDay(day: string) {
  return new Date(Date.parse(`${day}T00:00:00Z`) - KST_OFFSET_MS + DAY_MS - 1);
}

/** 유효기간과 환불 신청 기간을 세기 시작하는 날. 시행일 전에 충전한 분은 시행일이다(부칙) */
export function paidBaseDay(chargedAt: Date, effectiveDate = OVERHAUL_EFFECTIVE_DATE) {
  const day = kstDayOf(chargedAt);
  return day < effectiveDate ? effectiveDate : day;
}

/** 충전한 유료 크라운의 유효기간이 끝나는 때 */
export function paidExpiresAt(chargedAt: Date, effectiveDate = OVERHAUL_EFFECTIVE_DATE) {
  return endOfKstDay(addYears(paidBaseDay(chargedAt, effectiveDate), PAID_POINT_VALID_YEARS));
}

/** 환불을 신청할 수 있는 마지막 때. 유효기간을 늘릴 수 있는 상한이기도 하다 */
export function paidClaimUntil(chargedAt: Date, effectiveDate = OVERHAUL_EFFECTIVE_DATE) {
  return endOfKstDay(addYears(paidBaseDay(chargedAt, effectiveDate), PAID_POINT_CLAIM_YEARS));
}

/**
 * 1년 늘린 유효기간. 더 늘릴 수 없으면(상한에 닿았거나 환불 신청 기간이 끝남) null.
 * 유효기간은 늘 '충전한 날 + N년'이라, 지금 유효기간과 지금 시각보다 뒤인 가장 가까운 N년째를 고른다.
 * 그래서 이미 끝난 유효기간을 되살릴 때에도 지금 쓸 수 있는 날짜가 나온다.
 */
export function extendedExpiry(chargedAt: Date, expiresAt: Date, now: Date, effectiveDate = OVERHAUL_EFFECTIVE_DATE) {
  const base = paidBaseDay(chargedAt, effectiveDate);
  for (let years = PAID_POINT_VALID_YEARS; years <= PAID_POINT_CLAIM_YEARS; years++) {
    const next = endOfKstDay(addYears(base, years));
    if (next.getTime() > expiresAt.getTime() && next.getTime() > now.getTime()) return next;
  }
  return null;
}

/** 유효기간이 끝나기 전 알림·직접 연장 기간에 들어왔는지 */
export function inExpiryNoticeWindow(expiresAt: Date, now: Date, days = PAID_EXPIRY_NOTICE_DAYS) {
  return expiresAt.getTime() > now.getTime() && expiresAt.getTime() <= now.getTime() + days * DAY_MS;
}

/** "2027년 12월 7일" (만료 시각이 속한 한국 날짜) */
export function expiryDayLabel(at: Date) {
  const [y, m, d] = kstDayOf(at).split("-").map(Number);
  return `${y}년 ${m}월 ${d}일`;
}
