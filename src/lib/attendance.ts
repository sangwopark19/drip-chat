import "server-only";
import { and, eq } from "drizzle-orm";
import { db } from "@/db";
import { checkIns, user } from "@/db/schema";
import { clubCheckinBonus, touchActivity, welcomeBackMultiplier } from "@/lib/club";
import { EVENT_BONUS_DAYS } from "@/lib/config";
import { mailEnabled } from "@/lib/mail";
import { hasActivePass } from "@/lib/passes";
import { grantPoints, kstDay, shiftDay } from "@/lib/points";
import { attendedDays, loadStreak } from "@/lib/queries/wallet";
import { attendanceStamp, checkinRewardFor } from "@/lib/rewards-config";
import { attendanceRules, type AttendanceRules } from "@/lib/settings";

/*
 * 출석: KST 하루 한 번. 버튼(actions/rewards.ts)과 그날 첫 대화(api/chat)가 같은 함수로 기록하고 같은 보상을 준다.
 * 메일을 보낼 수 있는 환경에서는 이메일을 인증한 계정만 출석한다(다계정 남용 방지). 자격은 부르는 쪽이 확인한다.
 */

export type Attendance = {
  balance: number;
  reward: number;
  streak: number;
  /** 28칸 판에서 오늘 찍은 도장 번호 (운영하지 않으면 0) */
  stamp: number;
  attendanceBonus: number;
  plusBonus: number;
};

async function attendedOn(userId: string, day: string) {
  const [row] = await db.select({ day: checkIns.day }).from(checkIns).where(and(eq(checkIns.userId, userId), eq(checkIns.day, day)));
  return !!row;
}

/** 오늘 출석을 기록하고 보상을 준다. 이미 출석했으면 null. 기록과 지급은 함께 커밋해 한쪽만 남지 않는다. */
export async function recordAttendance(userId: string, source: "button" | "chat", rules?: AttendanceRules, day = kstDay()): Promise<Attendance | null> {
  // 오래 쉬다 돌아왔으면 이 출석부터 웰컴백 혜택을 받도록 활동을 먼저 기록한다.
  await touchActivity(userId);
  const { stamps } = rules ?? (await attendanceRules(day));
  const [{ checkedToday, streak: prev }, plus, before, [me]] = await Promise.all([
    loadStreak(userId, day),
    hasActivePass(userId, "checkin_plus"),
    stamps ? attendedDays(userId, stamps.from, shiftDay(day, -1)) : 0,
    db.select({ tier: user.clubTier, welcomeBackUntil: user.welcomeBackUntil }).from(user).where(eq(user.id, userId)),
  ]);
  if (checkedToday) return null;
  const streak = prev + 1;
  const stamp = stamps ? attendanceStamp(before + 1) : 0;
  const reward = checkinRewardFor(stamp, plus, stamps?.bonuses ?? [], {
    club: clubCheckinBonus(me?.tier ?? "knight"),
    welcomeMultiplier: welcomeBackMultiplier(me?.welcomeBackUntil ?? null),
  });
  const parts = [reward.attendanceBonus > 0 && `${stamp}번째 도장 보너스`, reward.club > 0 && "아른 클럽 가산", reward.welcome > 0 && "웰컴백 2배"].filter(Boolean);
  const label = `${source === "chat" ? "대화로 출석" : "출석 체크"} (${parts.length ? `${parts.join("·")} 포함` : `${streak}일 연속`})`;

  return db.transaction(async (tx) => {
    // (user_id, day) 기본키로 하루 한 번만 기록된다. 동시에 온 요청은 먼저 온 쪽이 커밋할 때까지 기다린 뒤 비켜난다.
    const inserted = await tx
      .insert(checkIns)
      .values({ userId, day, reward: reward.total, plus: reward.plus > 0 })
      .onConflictDoNothing()
      .returning({ day: checkIns.day });
    if (!inserted.length) return null;
    const opts = { kind: "bonus" as const, expiresInDays: EVENT_BONUS_DAYS };
    let balance = await grantPoints(userId, reward.total - reward.plus, "checkin", label, opts, tx);
    if (reward.plus > 0) balance = await grantPoints(userId, reward.plus, "checkin", "출석 플러스 보너스", opts, tx);
    return { balance, reward: reward.total, streak, stamp, attendanceBonus: reward.attendanceBonus, plusBonus: reward.plus };
  });
}

/** 출석 보상을 받을 수 있는 계정인지 (이용 제한은 대화·보상 화면이 먼저 막는다) */
export function canAttend(current: { emailVerified: boolean }) {
  return !mailEnabled() || current.emailVerified;
}

/**
 * 대화를 보낼 때 부른다. 대화 출석을 운영 중이면 오늘 출석을 기록하고, 오늘 출석한 상태인지도 돌려준다(무료 답변 자격).
 * 인증하지 않은 계정은 조용히 지나간다. 출석이 실패해도 대화는 막지 않는다.
 */
export async function attendByChat(current: { id: string; emailVerified: boolean }, rules: AttendanceRules, day: string): Promise<{ attended: boolean; record: Attendance | null }> {
  if (!rules.byChat && !rules.free) return { attended: false, record: null };
  try {
    if (await attendedOn(current.id, day)) return { attended: true, record: null };
    if (!rules.byChat || !canAttend(current)) return { attended: false, record: null };
    return { record: await recordAttendance(current.id, "chat", rules, day), attended: true };
  } catch (err) {
    console.error("[checkin:chat]", err);
    return { attended: false, record: null };
  }
}
