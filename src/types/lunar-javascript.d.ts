/** lunar-javascript(MIT)에서 쓰는 부분만 적은 형. 타입을 함께 배포하지 않는다. */
declare module "lunar-javascript" {
  export interface SolarDate {
    getYear(): number;
    getMonth(): number;
    getDay(): number;
    getHour(): number;
    getMinute(): number;
    getSecond(): number;
    getLunar(): LunarDate;
  }
  export interface EightChar {
    getYear(): string;
    getMonth(): string;
    getDay(): string;
    getTime(): string;
  }
  export interface LunarDate {
    getSolar(): SolarDate;
    /** 절기 이름과 시각(중국 표준시, UTC+8) */
    getJieQiTable(): Record<string, SolarDate>;
    getEightChar(): EightChar;
  }
  /** month가 음수면 윤달 */
  export const Lunar: { fromYmd(year: number, month: number, day: number): LunarDate };
  export const Solar: { fromYmdHms(y: number, m: number, d: number, hh: number, mm: number, ss: number): SolarDate };
}
