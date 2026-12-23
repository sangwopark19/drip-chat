import KoreanLunarCalendar from "korean-lunar-calendar";
import { Lunar, type SolarDate } from "lunar-javascript";

/*
 * 절기 시각과 음력 변환. 절기는 lunar-javascript, 음력은 한국 음력표(korean-lunar-calendar)를 쓴다.
 * lunar-javascript의 음력은 중국 음력이라 한국과 하루 다른 달이 있다(2027년 설날은 한국 2월 7일, 중국 2월 6일).
 * lunar-javascript의 절기 시각은 중국 표준시(UTC+8)라서 모두 절대 시각(UTC 밀리초)으로 바꿔 쓴다.
 * 한국 시간은 언제나 UTC+9로 본다. 1954~1961년 표준시(UTC+8:30)와 서머타임(1948~1960년 일부, 1987~1988년)은 반영하지 않는다.
 */

const HOUR = 3_600_000;

/** 양력 날짜와 한국 시각. hh가 null이면 태어난 시각을 모른다. */
export type BirthMoment = { y: number; m: number; d: number; hh: number | null; mm: number };
export type SolarTerm = { name: string; at: number };

/** 12절(달이 바뀌는 절기)과 그 달의 지지 번호(자 0 … 해 11) */
export const JIE: Readonly<Record<string, number>> = {
  立春: 2, 惊蛰: 3, 清明: 4, 立夏: 5, 芒种: 6, 小暑: 7, 立秋: 8, 白露: 9, 寒露: 10, 立冬: 11, 大雪: 0, 小寒: 1,
};
/** 12중기. 해가 별자리를 옮기는 시각(양자리 0 … 물고기자리 11) */
export const ZHONG: Readonly<Record<string, number>> = {
  春分: 0, 谷雨: 1, 小满: 2, 夏至: 3, 大暑: 4, 处暑: 5, 秋分: 6, 霜降: 7, 小雪: 8, 冬至: 9, 大寒: 10, 雨水: 11,
};
/** 앞뒤 해의 절기는 라이브러리가 영문 이름으로 준다 */
const ALIAS: Readonly<Record<string, string>> = {
  DA_XUE: "大雪", XIAO_HAN: "小寒", LI_CHUN: "立春", JING_ZHE: "惊蛰", DONG_ZHI: "冬至", DA_HAN: "大寒", YU_SHUI: "雨水",
};

const cache = new Map<number, SolarTerm[]>();

function solarToUtc(s: SolarDate, offsetHours: number) {
  return Date.UTC(s.getYear(), s.getMonth() - 1, s.getDay(), s.getHour(), s.getMinute(), s.getSecond()) - offsetHours * HOUR;
}

/** 해 y 앞뒤의 절기를 시각 순으로 */
export function termsAround(y: number): SolarTerm[] {
  const cached = cache.get(y);
  if (cached) return cached;
  const seen = new Map<string, SolarTerm>();
  for (const year of [y - 1, y, y + 1]) {
    for (const [raw, solar] of Object.entries(Lunar.fromYmd(year, 1, 1).getJieQiTable())) {
      const name = ALIAS[raw] ?? raw;
      const at = solarToUtc(solar, 8);
      seen.set(`${name}@${Math.round(at / HOUR)}`, { name, at });
    }
  }
  const list = [...seen.values()].sort((a, b) => a.at - b.at);
  cache.set(y, list);
  return list;
}

export function kstToUtc(y: number, m: number, d: number, hh = 12, mm = 0) {
  return Date.UTC(y, m - 1, d, hh, mm) - 9 * HOUR;
}

export function utcToKst(at: number) {
  const t = new Date(at + 9 * HOUR);
  return { y: t.getUTCFullYear(), m: t.getUTCMonth() + 1, d: t.getUTCDate(), hh: t.getUTCHours(), mm: t.getUTCMinutes() };
}

/** 음력 날짜를 양력으로. 없는 날짜면 null */
export function lunarToSolar(y: number, m: number, d: number, leap: boolean) {
  const calendar = new KoreanLunarCalendar();
  if (!calendar.setLunarDate(y, m, d, leap)) return null;
  const { year, month, day } = calendar.getSolarCalendar();
  return { y: year, m: month, d: day };
}

/** 시각 바로 앞과 뒤의 12절 */
export function jieBracket(at: number) {
  const jies = termsAround(utcToKst(at).y).filter((t) => t.name in JIE);
  const after = jies.findIndex((t) => t.at > at);
  return { prev: jies[after - 1], next: jies[after] };
}

/** 그 해 입춘 시각 */
export function lichun(y: number) {
  return termsAround(y).find((t) => t.name === "立春" && utcToKst(t.at).y === y)!.at;
}

/** 한국 날짜에 드는 절기 */
export function termsOnKstDate(y: number, m: number, d: number) {
  return termsAround(y).filter((t) => {
    const k = utcToKst(t.at);
    return k.y === y && k.m === m && k.d === d;
  });
}
