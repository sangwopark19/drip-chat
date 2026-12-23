import "server-only";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { sajuProfiles, user } from "@/db/schema";
import type { BirthMoment } from "./calendar";
import { dateText, oldEnough } from "./input";
import { computeSaju, type Gender } from "./saju";
import type { SajuInput } from "./shared";

/*
 * 내 사주. 회원이 저장을 눌렀을 때만 남기고, 한 명에 하나다.
 * 생년월일은 기본 프로필과 같은 값을 쓴다. 이미 다른 날짜가 있으면 묻지 않고 바꾸지 않는다(생일 보상도 이 값을 쓴다).
 */
export type SaveOutcome = "saved" | "young" | "mismatch";

export async function saveSajuProfile(userId: string, input: SajuInput, birth: BirthMoment, today: string, replace: boolean): Promise<SaveOutcome> {
  if (!oldEnough(birth, today)) return "young";
  return db.transaction(async (tx) => {
    const [me] = await tx.select({ birthDate: user.birthDate, gender: user.gender }).from(user).where(eq(user.id, userId)).for("update");
    const birthDate = dateText(birth);
    const changesDate = me.birthDate !== null && me.birthDate !== birthDate;
    const changesGender = me.gender !== "" && input.gender !== "" && me.gender !== input.gender;
    if ((changesDate || changesGender) && !replace) return "mismatch";
    await tx.update(user).set({ birthDate, ...(input.gender ? { gender: input.gender } : {}) }).where(eq(user.id, userId));
    const result = computeSaju({ ...birth, gender: input.gender });
    const values = { birthTime: input.time, calendar: input.calendar, leapMonth: input.calendar === "lunar" && input.leap, result, ruleVersion: result.ruleVersion };
    await tx.insert(sajuProfiles).values({ userId, ...values })
      .onConflictDoUpdate({ target: sajuProfiles.userId, set: { ...values, updatedAt: new Date() } });
    return "saved";
  });
}

type SajuProfile = typeof sajuProfiles.$inferSelect;

/** 저장한 결과. outdated면 저장한 뒤 기본 프로필의 생년월일이나 성별이 바뀌어 결과가 달라졌다 */
export async function getSajuProfile(userId: string): Promise<(SajuProfile & { outdated: boolean }) | null> {
  const [row] = await db.select({ profile: sajuProfiles, birthDate: user.birthDate, gender: user.gender })
    .from(sajuProfiles).innerJoin(user, eq(user.id, sajuProfiles.userId)).where(eq(sajuProfiles.userId, userId));
  return row ? { ...row.profile, outdated: isOutdated(row.profile, row) } : null;
}

/** 태어난 시각과 운세 결과를 지운다. 생년월일은 기본 프로필에서 따로 지운다. */
export async function deleteSajuProfile(userId: string) {
  await db.delete(sajuProfiles).where(eq(sajuProfiles.userId, userId));
}

/** 생년월일을 지웠으면 견줄 수 없어 false */
function isOutdated(profile: SajuProfile, me: { birthDate: string | null; gender: string }) {
  if (!me.birthDate) return false;
  const [y, m, d] = me.birthDate.split("-").map(Number);
  const [hh, mm] = profile.birthTime ? profile.birthTime.split(":").map(Number) : [null, 0];
  const now = computeSaju({ y, m, d, hh, mm, gender: me.gender as Gender });
  // jsonb는 열쇠 순서를 지키지 않으므로 차례를 적어 견준다.
  const essence = ({ pillars: p, daewoon }: typeof now) => [p.year.name, p.month.name, p.day.name, p.hour?.name, daewoon?.name].join();
  return essence(now) !== essence(profile.result);
}
