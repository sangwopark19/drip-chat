import { CHECKIN_PLUS_BONUS, CHECKIN_REWARD } from "@/lib/config";

/*
 * 관리자 화면에서 바꾸는 리워드 값(룰렛 칸, 누적 출석 보너스, 충전 스텝업)의 형식. 서버 지급과 관리자 입력 검증이 같은 함수를 쓴다.
 * 운영 설정에는 글자로 저장한다: 룰렛 "금액:상대 확률", 누적 출석 "도장 번호:보너스", 스텝업 "이달 n번째 충전:보너스 %"를 쉼표로 구분.
 * 누적 출석은 시작일부터 출석한 날마다 도장을 하나 찍는 28칸 판이다. 빠진 날이 있어도 이어지고, 28칸을 채우면 다음 출석부터 1칸으로 돌아간다.
 */

/** 룰렛 칸: 당첨 금액(드립)과 상대 확률 */
export type RouletteSlot = { amount: number; weight: number };
/** 누적 출석 보너스: 28칸 도장판의 day번째 도장을 찍는 날 bonus를 더 준다 */
export type AttendanceBonus = { day: number; bonus: number };
/** 충전 스텝업: 이달(KST) nth번째 충전부터 결제 금액의 rate%를 보너스로 더 준다 (더 큰 nth 단계가 있으면 그 단계까지) */
export type StepUpRate = { nth: number; rate: number };

/** 기대값 100드립, 최대 1,000드립 (정책안 v2.8 '기대값 100 안팎') */
export const DEFAULT_ROULETTE_SLOTS = "50:45, 80:25, 100:15, 200:9, 300:4, 500:1.5, 1000:0.5";
export const DEFAULT_ATTENDANCE_BONUSES = "3:50, 5:50, 7:100, 14:200, 28:300";
export const DEFAULT_STEP_UP_RATES = "2:2, 3:3, 4:5";

export const ROULETTE_SLOTS_MIN = 2;
export const ROULETTE_SLOTS_MAX = 12;
export const ATTENDANCE_BONUSES_MAX = 5;
/** 누적 출석 도장판의 칸 수. 다 채우면 다음 출석부터 새 판을 시작한다 */
export const ATTENDANCE_STAMPS = 28;
/** 출석한 날 받는 무료 답변의 하루 상한 (입력 실수 방지) */
export const FREE_REPLIES_MAX = 30;
export const STEP_UP_RATES_MAX = 6;
/** 한 번에 줄 수 있는 최대 보너스 (입력 실수 방지) */
const REWARD_AMOUNT_MAX = 100_000;

type Parsed<T> = { ok: true; value: T } | { ok: false; error: string };

/** "a:b, c:d" → [[a, b], [c, d]]. 빈 칸·형식 오류면 null */
function pairs(text: string): [string, string][] | null {
  const items = text
    .split(/[,\n]/)
    .map((s) => s.trim())
    .filter(Boolean);
  const out: [string, string][] = [];
  for (const item of items) {
    const m = item.match(/^([^:\s]+)\s*:\s*([^:\s]+)$/);
    if (!m) return null;
    out.push([m[1], m[2]]);
  }
  return out;
}

const isWhole = (s: string) => /^\d+$/.test(s);

export function parseRouletteSlots(text: string): Parsed<RouletteSlot[]> {
  const list = pairs(text);
  if (!list) return { ok: false, error: "룰렛 칸은 '금액:확률'을 쉼표로 구분해 입력하세요 (예: 100:40, 200:25)" };
  if (list.length < ROULETTE_SLOTS_MIN || list.length > ROULETTE_SLOTS_MAX) {
    return { ok: false, error: `룰렛 칸은 ${ROULETTE_SLOTS_MIN}~${ROULETTE_SLOTS_MAX}개로 정하세요` };
  }
  const slots: RouletteSlot[] = [];
  for (const [a, w] of list) {
    if (!isWhole(a) || Number(a) < 1 || Number(a) > REWARD_AMOUNT_MAX) {
      return { ok: false, error: `룰렛 금액은 1~${REWARD_AMOUNT_MAX.toLocaleString()} 사이 정수로 입력하세요` };
    }
    // 추첨은 확률을 100배 한 정수로 고르므로 소수 둘째 자리까지만 받는다.
    if (!/^\d+(\.\d{1,2})?$/.test(w) || !(Number(w) > 0) || Number(w) > 10_000) {
      return { ok: false, error: "룰렛 확률은 0보다 크고 10,000 이하인 숫자(소수 둘째 자리까지)로 입력하세요" };
    }
    slots.push({ amount: Number(a), weight: Number(w) });
  }
  return { ok: true, value: slots };
}

export function parseAttendanceBonuses(text: string): Parsed<AttendanceBonus[]> {
  const list = pairs(text);
  if (!list) return { ok: false, error: "누적 출석 보너스는 '도장 번호:보너스'를 쉼표로 구분해 입력하세요 (예: 7:100, 14:200)" };
  if (list.length < 1 || list.length > ATTENDANCE_BONUSES_MAX) return { ok: false, error: `누적 출석 보너스는 1~${ATTENDANCE_BONUSES_MAX}개로 정하세요` };
  const bonuses: AttendanceBonus[] = [];
  for (const [d, b] of list) {
    if (!isWhole(d) || Number(d) < 2 || Number(d) > ATTENDANCE_STAMPS) return { ok: false, error: `도장 번호는 2~${ATTENDANCE_STAMPS} 사이 정수로 입력하세요` };
    if (!isWhole(b) || Number(b) < 1 || Number(b) > REWARD_AMOUNT_MAX) {
      return { ok: false, error: `누적 출석 보너스는 1~${REWARD_AMOUNT_MAX.toLocaleString()} 사이 정수로 입력하세요` };
    }
    if (bonuses.some((x) => x.day === Number(d))) return { ok: false, error: "같은 도장 번호를 두 번 넣을 수 없어요" };
    bonuses.push({ day: Number(d), bonus: Number(b) });
  }
  return { ok: true, value: bonuses.sort((x, y) => x.day - y.day) };
}

export function parseStepUpRates(text: string): Parsed<StepUpRate[]> {
  const list = pairs(text);
  if (!list) return { ok: false, error: "충전 스텝업은 '몇 번째 충전:보너스 %'를 쉼표로 구분해 입력하세요 (예: 2:2, 3:3, 4:5)" };
  if (list.length < 1 || list.length > STEP_UP_RATES_MAX) return { ok: false, error: `충전 스텝업은 1~${STEP_UP_RATES_MAX}단계로 정하세요` };
  const rates: StepUpRate[] = [];
  for (const [n, r] of list) {
    if (!isWhole(n) || Number(n) < 2 || Number(n) > 30) return { ok: false, error: "몇 번째 충전인지는 2~30 사이 정수로 입력하세요" };
    if (!/^\d+(\.\d)?$/.test(r) || !(Number(r) > 0) || Number(r) > 25) return { ok: false, error: "스텝업 보너스는 0보다 크고 25 이하인 %로 입력하세요 (소수 첫째 자리까지)" };
    if (rates.some((x) => x.nth === Number(n))) return { ok: false, error: "같은 단계를 두 번 넣을 수 없어요" };
    rates.push({ nth: Number(n), rate: Number(r) });
  }
  return { ok: true, value: rates.sort((x, y) => x.nth - y.nth) };
}

export function formatRouletteSlots(slots: readonly RouletteSlot[]) {
  return slots.map((s) => `${s.amount}:${s.weight}`).join(", ");
}

export function formatAttendanceBonuses(bonuses: readonly AttendanceBonus[]) {
  return bonuses.map((b) => `${b.day}:${b.bonus}`).join(", ");
}

export function formatStepUpRates(rates: readonly StepUpRate[]) {
  return rates.map((r) => `${r.nth}:${r.rate}`).join(", ");
}

/** 이달 nth번째 충전의 스텝업 보너스 비율(%). 해당 단계가 없으면 0 */
export function stepUpRateFor(nth: number, rates: readonly StepUpRate[]) {
  return rates.filter((r) => r.nth <= nth).at(-1)?.rate ?? 0;
}

/** 한 번 돌릴 때 평균 당첨 금액과 최대 금액 */
export function rouletteSummary(slots: readonly RouletteSlot[]) {
  const total = slots.reduce((s, r) => s + r.weight, 0);
  const expected = total > 0 ? slots.reduce((s, r) => s + (r.amount * r.weight) / total, 0) : 0;
  return { expected, max: Math.max(0, ...slots.map((s) => s.amount)) };
}

// ── 출석 보상 계산 (서버 지급·화면 미리보기 공용) ─────────────────────

export type CheckinReward = { base: number; attendanceBonus: number; plus: number; club: number; welcome: number; total: number };

/** 시작일부터 출석한 날 수 → 지금 판의 도장 번호 (1~28, 출석한 날이 없으면 0) */
export function attendanceStamp(count: number) {
  return count > 0 ? ((count - 1) % ATTENDANCE_STAMPS) + 1 : 0;
}

/**
 * 오늘 찍는 도장 번호·출석 플러스 보유 여부·운영 중인 누적 출석 보너스(꺼져 있으면 빈 목록)로 보상을 정한다.
 * extra.club: 아른 클럽 출석 가산(lib/club-tiers.ts), extra.welcomeMultiplier: 웰컴백 기간 기본 보상 배수(E6).
 */
export function checkinRewardFor(
  stamp: number,
  plus: boolean,
  bonuses: readonly AttendanceBonus[],
  extra: { club?: number; welcomeMultiplier?: number } = {},
): CheckinReward {
  const attendanceBonus = bonuses.reduce((sum, b) => (stamp === b.day ? sum + b.bonus : sum), 0);
  const plusBonus = plus ? CHECKIN_PLUS_BONUS : 0;
  const club = extra.club ?? 0;
  const welcome = CHECKIN_REWARD * ((extra.welcomeMultiplier ?? 1) - 1);
  return {
    base: CHECKIN_REWARD,
    attendanceBonus,
    plus: plusBonus,
    club,
    welcome,
    total: CHECKIN_REWARD + attendanceBonus + plusBonus + club + welcome,
  };
}

/** stamp번째 도장을 찍은 뒤, 다음 누적 보너스까지 남은 출석 일수와 그 도장·보너스. 이번 판에 남은 보너스가 없으면 다음 판의 첫 보너스. 운영하지 않으면 null */
export function nextAttendanceBonus(stamp: number, bonuses: readonly AttendanceBonus[]): { inDays: number; day: number; bonus: number } | null {
  const next = bonuses.find((b) => b.day > stamp);
  if (next) return { inDays: next.day - stamp, day: next.day, bonus: next.bonus };
  const first = bonuses[0];
  return first ? { inDays: ATTENDANCE_STAMPS - stamp + first.day, day: first.day, bonus: first.bonus } : null;
}
