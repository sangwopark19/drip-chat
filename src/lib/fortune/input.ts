import "server-only";
import { z } from "zod";
import { fullAge, isValidDate, MIN_SIGNUP_AGE } from "@/components/me/limits";
import { lunarToSolar, type BirthMoment } from "./calendar";
import { TAROT_TOPICS } from "./shared";

/* 이용자가 넣은 값 확인. 비회원이 넣은 생년월일은 계산에만 쓰고, 저장하거나 기록에 남기지 않는다. */

const parts = { y: z.int().min(1900).max(2100), m: z.int().min(1).max(12), d: z.int().min(1).max(31) };
const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/).nullable();

export const sajuInputSchema = z.strictObject({
  ...parts, calendar: z.enum(["solar", "lunar"]), leap: z.boolean(), time, gender: z.enum(["female", "male", ""]),
});
export const starInputSchema = z.strictObject({ ...parts, time });
export const topicSchema = z.enum(TAROT_TOPICS.map((t) => t.id));

const pad = (n: number) => String(n).padStart(2, "0");
export const dateText = (t: { y: number; m: number; d: number }) => `${t.y}-${pad(t.m)}-${pad(t.d)}`;

/** 양력 한국 시각으로 바꾼다. 없는 날짜거나 앞날이면 까닭을 글로 돌려준다. */
export function birthMoment(input: { y: number; m: number; d: number; time: string | null; calendar?: "solar" | "lunar"; leap?: boolean }, today: string): BirthMoment | string {
  const lunar = input.calendar === "lunar";
  if (lunar && input.leap && !lunarToSolar(input.y, input.m, 1, true)) return `${input.y}년에는 윤${input.m}월이 없어요.`;
  const date = lunar ? lunarToSolar(input.y, input.m, input.d, input.leap ?? false) : { y: input.y, m: input.m, d: input.d };
  if (!date) return "없는 음력 날짜예요.";
  const text = dateText(date);
  if (!isValidDate(text)) return "없는 날짜예요.";
  if (text > today || text < "1900-01-01") return "생년월일을 다시 확인해 주세요.";
  const [hh, mm] = input.time ? input.time.split(":").map(Number) : [null, 0];
  return { ...date, hh, mm };
}

export const oldEnough = (birth: { y: number; m: number; d: number }, today: string) => fullAge(dateText(birth), today) >= MIN_SIGNUP_AGE;
