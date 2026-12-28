import { JIE, jieBracket, kstToUtc, lichun, termsOnKstDate, type BirthMoment, type SolarTerm } from "./calendar";

/*
 * 사주 계산. 같은 입력이면 늘 같은 결과가 나온다. AI는 쓰지 않는다.
 * 명리 기준은 기획 저장소 drip-chat-planning 30_planning/37_새해_운세_사주_모듈/제작_방안.md §4(2026-12-09 확정)를 따른다.
 * 규칙을 바꾸면 RULE_VERSION을 올린다. 저장한 결과는 저장한 때의 규칙 그대로 보여 준다.
 */
export const RULE_VERSION = "saju-2027.1";

export const STEMS = ["갑", "을", "병", "정", "무", "기", "경", "신", "임", "계"] as const;
export const BRANCHES = ["자", "축", "인", "묘", "진", "사", "오", "미", "신", "유", "술", "해"] as const;
export const ELEMENTS = ["목", "화", "토", "금", "수"] as const;
const ANIMALS = ["쥐", "소", "호랑이", "토끼", "용", "뱀", "말", "양", "원숭이", "닭", "개", "돼지"] as const;
export const STEM_EL = [0, 0, 1, 1, 2, 2, 3, 3, 4, 4] as const;
export const BRANCH_EL = [4, 2, 0, 0, 2, 1, 1, 2, 3, 3, 2, 4] as const;
/** 지지의 본기 천간. 십신과 음양은 본기로 본다(§4.1) */
const BRANCH_MAIN = [9, 5, 0, 1, 4, 2, 3, 5, 6, 7, 4, 8] as const;
export const TEN_GODS = ["비견", "겁재", "식신", "상관", "편재", "정재", "편관", "정관", "편인", "정인"] as const;
export type TenGod = (typeof TEN_GODS)[number];
const GROUPS = ["비겁", "식상", "재성", "관성", "인성"] as const;
type Group = (typeof GROUPS)[number];
const groupOf = (god: TenGod): Group => GROUPS[Math.floor(TEN_GODS.indexOf(god) / 2)];
export const SAJU_FIELDS = ["일과공부", "재물", "사람과연애", "마음가짐"] as const;
export type Strength = "신강" | "중화" | "신약";
export type Gender = "female" | "male" | "";

/** 2027 정미년 */
const SEUN_STEM = 3;
/** 동경 135도 표준시와 서울(약 127도)의 차이 */
const SEOUL_CORRECTION_MIN = 32;

type Pillar = { stem: number; branch: number; name: string };
type Slot = { key: string; stem?: number; branch?: number; w: number };
type Cell = { char: string; el: number; god: TenGod | null };
export type PillarView = { name: string; stem: Cell; branch: Cell };

const mod = (n: number, m: number) => ((n % m) + m) % m;
const pillar = (stem: number, branch: number): Pillar => ({ stem, branch, name: STEMS[stem] + BRANCHES[branch] });
const sixty = (i: number) => pillar(i % 10, i % 12);
const stemLabel = (s: number) => STEMS[s] + ELEMENTS[STEM_EL[s]];
const branchLabel = (b: number) => BRANCHES[b] + ELEMENTS[BRANCH_EL[b]];

/** 일간 d에게 천간 x가 어떤 십신인지 */
export function tenGod(d: number, x: number): TenGod {
  const relation = mod(STEM_EL[x] - STEM_EL[d], 5); // 0 같음, 1 내가 낳음, 2 내가 이김, 3 나를 이김, 4 나를 낳음
  return TEN_GODS[relation * 2 + (d % 2 === x % 2 ? 0 : 1)];
}

/** §4.4 정미년의 미토와 일지의 관계. 겹치면 충, 형, 육합, 반합, 해와 원진, 같은 글자 순으로 하나만 */
export function branchRelation(b: number) {
  const relations: Partial<Record<number, string>> = { 1: "충", 10: "형", 6: "육합", 11: "반합", 3: "반합", 0: "해원진", 7: "같은글자" };
  return relations[b] ?? "무난";
}

function shiftMinutes(t: { y: number; m: number; d: number; hh: number; mm: number }, minutes: number) {
  const x = new Date(Date.UTC(t.y, t.m - 1, t.d, t.hh, t.mm) + minutes * 60_000);
  return { y: x.getUTCFullYear(), m: x.getUTCMonth() + 1, d: x.getUTCDate(), hh: x.getUTCHours(), mm: x.getUTCMinutes() };
}

/** 2000-01-01은 무오일(54) */
function dayPillar(t: { y: number; m: number; d: number }) {
  return sixty(mod(54 + Math.round((Date.UTC(t.y, t.m - 1, t.d) - Date.UTC(2000, 0, 1)) / 86_400_000), 60));
}

export type PillarOptions = {
  /** 태어난 시각을 서울 경도에 맞춰 32분 당긴다 */
  lonCorrect?: boolean;
  /** next: 23시부터 다음 날로 본다. split: 일주는 그날로 두고 시주만 다음 날 자시로 본다(야자시). */
  jasi?: "next" | "split";
};

/** 네 기둥. 서비스는 기본값(경도 보정, 23시부터 다음 날)만 쓴다. 다른 선택은 만세력과 맞춰 보는 시험에 쓴다. */
export function fourPillars(input: BirthMoment, { lonCorrect = true, jasi = "next" }: PillarOptions = {}) {
  const known = input.hh !== null;
  const clock = { y: input.y, m: input.m, d: input.d, hh: input.hh ?? 12, mm: known ? input.mm : 0 };
  const at = kstToUtc(clock.y, clock.m, clock.d, clock.hh, clock.mm);

  const yearIndex = mod((at >= lichun(input.y) ? input.y : input.y - 1) - 1984, 60);
  const year = sixty(yearIndex);

  const { prev, next } = jieBracket(at);
  const monthBranch = JIE[prev.name];
  const month = pillar(mod(year.stem * 2 + 2 + mod(monthBranch - 2, 12), 10), monthBranch);

  const local = known && lonCorrect ? shiftMinutes(clock, -SEOUL_CORRECTION_MIN) : clock;
  const late = known && local.hh === 23;
  const day = dayPillar(late && jasi === "next" ? shiftMinutes(local, 1440) : local);

  let hour: Pillar | null = null;
  if (known) {
    const branch = Math.floor(mod(local.hh * 60 + local.mm + 60, 1440) / 120);
    const base = late && jasi === "split" ? (day.stem + 1) % 10 : day.stem;
    hour = pillar(mod(base * 2 + branch, 10), branch);
  }
  return { year, month, day, hour, at, prev, next };
}

/** 2027년 2월(임인)부터 2028년 1월(계축)까지 */
const MONTHS_2027 = Array.from({ length: 12 }, (_, i) => ({
  label: i < 11 ? `${i + 2}월` : "2028년 1월", ...pillar(mod(8 + i, 10), mod(2 + i, 12)),
}));

type Daewoon = { start: number; name: string; age: number; god: TenGod; before: boolean; changes: boolean };

/** §4.5 대운. 성별을 모르면 앞으로 가는지 뒤로 가는지 정할 수 없어 null */
function daewoonOf(p: { year: Pillar; month: Pillar; day: Pillar; at: number; prev: SolarTerm; next: SolarTerm }, birthYear: number, gender: Gender): Daewoon | null {
  if (!gender) return null;
  const forward = (p.year.stem % 2 === 0) === (gender === "male");
  const days = Math.abs((forward ? p.next.at : p.prev.at) - p.at) / 86_400_000;
  const start = Math.max(1, Math.round(days / 3));
  const step = Math.floor((2027 - birthYear - start) / 10);
  const before = step < 0;
  const nth = before ? 0 : Math.min(step, 9);
  const monthIndex = Array.from({ length: 60 }, (_, i) => i).find((i) => i % 10 === p.month.stem && i % 12 === p.month.branch)!;
  const current = sixty(mod(monthIndex + (forward ? nth + 1 : -(nth + 1)), 60));
  return {
    start, name: current.name, age: start + 10 * nth, god: tenGod(p.day.stem, current.stem),
    before, changes: !before && (2027 - birthYear - start) % 10 === 0,
  };
}

/** 가장 치우친 것 두 개까지. 셋 이상이면 많음, 하나도 없으면 없음 */
function skewKeys(prefix: string, names: readonly string[], counts: readonly number[]) {
  const many = names.map((name, i) => ({ name, count: counts[i] })).filter((x) => x.count >= 3).sort((a, b) => b.count - a.count);
  const none = names.filter((_, i) => counts[i] === 0);
  return [...many.map((x) => `${prefix}-${x.name}-많음`), ...none.map((name) => `${prefix}-${name}-없음`)].slice(0, 2);
}

/** §4.2 일간을 돕는 힘의 비율, §4.3 강약을 맞추는 오행 */
function balance(dayStem: number, slots: { group: Group; w: number }[], elements: readonly number[]) {
  const sum = (list: typeof slots) => list.reduce((total, s) => total + s.w, 0);
  const ratio = sum(slots.filter((s) => s.group === "비겁" || s.group === "인성")) / sum(slots);
  const strength: Strength = ratio >= 0.55 ? "신강" : ratio <= 0.4 ? "신약" : "중화";
  const groups: readonly Group[] = strength === "신강" ? ["식상", "재성", "관성"] : ["인성", "비겁"];
  const candidates = strength === "중화" ? [0, 1, 2, 3, 4] : groups.map((g) => mod(STEM_EL[dayStem] + GROUPS.indexOf(g), 5));
  const yongsin = candidates.reduce((best, el) => (elements[el] < elements[best] ? el : best));
  return { ratio, strength, yongsin };
}

/** 화면, 조각 고르기, 대화가 함께 쓰는 계산 결과. 생년월일과 태어난 시각은 담지 않는다. 회원이 저장하면 이 값이 그대로 남는다. */
export type SajuResult = {
  ruleVersion: string;
  pillars: { year: PillarView; month: PillarView; day: PillarView; hour: PillarView | null };
  dayMaster: { label: string; el: number };
  zodiac: string;
  elements: number[];
  ratio: number;
  strength: Strength;
  yongsin: number;
  seun: { god: TenGod; relation: string; yongsin: "도움" | "막음" | "섞임" };
  dayBranch: string;
  skew: string[];
  daewoon: Daewoon | null;
  months: { label: string; name: string; god: TenGod }[];
  /** 태어난 날에 절기가 들어 시각에 따라 월주가 달라질 수 있다 */
  termDay: boolean;
};

export function computeSaju(input: BirthMoment & { gender: Gender }, options?: PillarOptions): SajuResult {
  const p = fourPillars(input, options);
  const d = p.day.stem;
  const cells: Slot[] = [
    { key: "year", stem: p.year.stem, w: 1 }, { key: "year", branch: p.year.branch, w: 1 },
    { key: "month", stem: p.month.stem, w: 1 }, { key: "month", branch: p.month.branch, w: 3 },
    { key: "day", branch: p.day.branch, w: 2 },
    ...(p.hour ? [{ key: "hour", stem: p.hour.stem, w: 1 }, { key: "hour", branch: p.hour.branch, w: 1 }] : []),
  ];
  const slots = cells.map((s) => ({
    w: s.w,
    el: s.stem !== undefined ? STEM_EL[s.stem] : BRANCH_EL[s.branch!],
    group: groupOf(tenGod(d, s.stem ?? BRANCH_MAIN[s.branch!])),
  }));
  const elements = ELEMENTS.map((_, el) => slots.filter((s) => s.el === el).length + (STEM_EL[d] === el ? 1 : 0));
  const { ratio, strength, yongsin } = balance(d, slots, elements);
  const view = (x: Pillar, isDay = false): PillarView => ({
    name: x.name,
    stem: { char: STEMS[x.stem], el: STEM_EL[x.stem], god: isDay ? null : tenGod(d, x.stem) },
    branch: { char: BRANCHES[x.branch], el: BRANCH_EL[x.branch], god: tenGod(d, BRANCH_MAIN[x.branch]) },
  });
  return {
    ruleVersion: RULE_VERSION,
    pillars: { year: view(p.year), month: view(p.month), day: view(p.day, true), hour: p.hour && view(p.hour) },
    dayMaster: { label: stemLabel(d), el: STEM_EL[d] },
    zodiac: ANIMALS[p.year.branch],
    elements, ratio, strength, yongsin,
    seun: { god: tenGod(d, SEUN_STEM), relation: branchRelation(p.day.branch), yongsin: yongsin === 1 || yongsin === 2 ? "도움" : yongsin === 0 ? "섞임" : "막음" },
    dayBranch: branchLabel(p.day.branch),
    skew: [...skewKeys("B", ELEMENTS, elements), ...skewKeys("C", GROUPS, GROUPS.map((g) => slots.filter((s) => s.group === g).length))],
    daewoon: daewoonOf(p, input.y, input.gender),
    months: MONTHS_2027.map((m) => ({ label: m.label, name: m.name, god: tenGod(d, m.stem) })),
    termDay: input.hh === null && termsOnKstDate(input.y, input.m, input.d).some((t) => t.name in JIE),
  };
}
