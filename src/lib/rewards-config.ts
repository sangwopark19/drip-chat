import { CHECKIN_PLUS_BONUS, CHECKIN_REWARD } from "@/lib/config";

/*
 * 관리자 화면에서 바꾸는 리워드 값(룰렛 칸, 연속 출석 보너스)의 형식. 서버 지급과 관리자 입력 검증이 같은 함수를 쓴다.
 * 운영 설정에는 글자로 저장한다: 룰렛 "금액:상대 확률", 연속 출석 "연속 일수:보너스"를 쉼표로 구분.
 */

/** 룰렛 칸: 당첨 금액(드립)과 상대 확률 */
export type RouletteSlot = { amount: number; weight: number };
/** 연속 출석 보너스: 연속 일수가 day의 배수가 되는 날 bonus를 더 준다 */
export type StreakBonus = { day: number; bonus: number };

export const DEFAULT_ROULETTE_SLOTS = "100:40, 200:25, 300:15, 500:10, 1000:7, 3000:2.5, 10000:0.5";
export const DEFAULT_STREAK_BONUSES = "3:200, 7:700";

export const ROULETTE_SLOTS_MIN = 2;
export const ROULETTE_SLOTS_MAX = 12;
export const STREAK_BONUSES_MAX = 5;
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

export function parseStreakBonuses(text: string): Parsed<StreakBonus[]> {
  const list = pairs(text);
  if (!list) return { ok: false, error: "연속 출석 보너스는 '연속 일수:보너스'를 쉼표로 구분해 입력하세요 (예: 3:200, 7:700)" };
  if (list.length < 1 || list.length > STREAK_BONUSES_MAX) return { ok: false, error: `연속 출석 보너스는 1~${STREAK_BONUSES_MAX}개로 정하세요` };
  const bonuses: StreakBonus[] = [];
  for (const [d, b] of list) {
    if (!isWhole(d) || Number(d) < 2 || Number(d) > 365) return { ok: false, error: "연속 일수는 2~365 사이 정수로 입력하세요" };
    if (!isWhole(b) || Number(b) < 1 || Number(b) > REWARD_AMOUNT_MAX) {
      return { ok: false, error: `연속 출석 보너스는 1~${REWARD_AMOUNT_MAX.toLocaleString()} 사이 정수로 입력하세요` };
    }
    if (bonuses.some((x) => x.day === Number(d))) return { ok: false, error: "같은 연속 일수를 두 번 넣을 수 없어요" };
    bonuses.push({ day: Number(d), bonus: Number(b) });
  }
  return { ok: true, value: bonuses.sort((x, y) => x.day - y.day) };
}

export function formatRouletteSlots(slots: readonly RouletteSlot[]) {
  return slots.map((s) => `${s.amount}:${s.weight}`).join(", ");
}

export function formatStreakBonuses(bonuses: readonly StreakBonus[]) {
  return bonuses.map((b) => `${b.day}:${b.bonus}`).join(", ");
}

/** 한 번 돌릴 때 평균 당첨 금액과 최대 금액 */
export function rouletteSummary(slots: readonly RouletteSlot[]) {
  const total = slots.reduce((s, r) => s + r.weight, 0);
  const expected = total > 0 ? slots.reduce((s, r) => s + (r.amount * r.weight) / total, 0) : 0;
  return { expected, max: Math.max(0, ...slots.map((s) => s.amount)) };
}

// ── 출석 보상 계산 (서버 지급·화면 미리보기 공용) ─────────────────────

export type CheckinReward = { base: number; streakBonus: number; plus: number; total: number };

/** 연속 출석 일수(오늘 포함)·출석 플러스 보유 여부·운영 중인 연속 출석 보너스(꺼져 있으면 빈 목록)로 보상을 정한다. */
export function checkinRewardFor(streak: number, plus: boolean, bonuses: readonly StreakBonus[]): CheckinReward {
  const streakBonus = bonuses.reduce((sum, b) => (streak > 0 && streak % b.day === 0 ? sum + b.bonus : sum), 0);
  const plusBonus = plus ? CHECKIN_PLUS_BONUS : 0;
  return { base: CHECKIN_REWARD, streakBonus, plus: plusBonus, total: CHECKIN_REWARD + streakBonus + plusBonus };
}

/** streak일째를 마친 뒤, 다음 연속 보너스까지 남은 날과 그날의 보너스. 보너스가 없으면 null */
export function nextStreakBonus(streak: number, bonuses: readonly StreakBonus[]): { inDays: number; day: number; bonus: number } | null {
  const candidates = bonuses.map((b) => {
    const day = (Math.floor(streak / b.day) + 1) * b.day;
    return { inDays: day - streak, day };
  });
  if (candidates.length === 0) return null;
  const inDays = Math.min(...candidates.map((c) => c.inDays));
  const day = streak + inDays;
  // 같은 날 여러 보너스가 겹치면 합친다 (예: 21일째는 3일·7일 보너스 모두).
  const bonus = bonuses.reduce((sum, b) => (day % b.day === 0 ? sum + b.bonus : sum), 0);
  return { inDays, day, bonus };
}
