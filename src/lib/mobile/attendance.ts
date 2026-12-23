import "server-only";
import { eq } from "drizzle-orm";
import type { Attendance as AppAttendance } from "@areun/mobile-contracts";
import { db } from "@/db";
import { user } from "@/db/schema";
import { attendByChat } from "@/lib/attendance";
import { EVENT_BONUS_DAYS } from "@/lib/config";
import { checkinStatus } from "@/lib/queries/wallet";
import { ATTENDANCE_STAMPS } from "@/lib/rewards-config";
import type { AttendanceRules } from "@/lib/settings";
import { chatModelAllowed, chatModelId } from "./ai-policy";

/*
 * 앱의 출석과 무료 답변. 기록(check_ins, free_reply_uses)과 보상 계산은 웹과 같은 함수를 써서 합쳐서 하루 한 번, 같은 횟수를 나눠 쓴다.
 * 무료 답변 모델이 앱 이용자가 동의한 수신 목록에 없으면 앱에서는 무료 답변을 보여 주지도 쓰지도 않는다.
 */

/** 앱에 보여 줄 오늘의 출석, 도장판과 무료 답변 */
export async function mobileAttendance(userId: string): Promise<AppAttendance> {
  const { checkedToday, canAttend, byChat, receivedToday, preview, stamps, next, free } = await checkinStatus(userId);
  return {
    state: checkedToday ? "done" : byChat ? "ready" : canAttend ? "off" : "verify",
    reward: receivedToday?.total ?? preview.total,
    days: EVENT_BONUS_DAYS,
    stamps: stamps && { ...stamps, total: ATTENDANCE_STAMPS },
    next,
    free: free && chatModelAllowed(free.modelId)
      ? { name: free.name, limit: free.limit, left: free.left, ready: free.ready, own: free.modelId === chatModelId() }
      : null,
  };
}

/** 앱 대화를 보낼 때 오늘 출석을 인정한다. 지급은 이 안에서 따로 커밋되므로 지갑을 잠그는 트랜잭션 밖에서 부른다. */
export async function attendByTurn(userId: string, rules: AttendanceRules, day: string) {
  const [account] = await db.select({ emailVerified: user.emailVerified }).from(user).where(eq(user.id, userId));
  return account ? attendByChat({ id: userId, ...account }, rules, day) : { attended: false, record: null };
}
