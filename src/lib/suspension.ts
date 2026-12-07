import "server-only";
import { companyEmail } from "@/components/legal/company";
import { db } from "@/db";
import { adminActions } from "@/db/schema";
import { sendMail } from "@/lib/mail";
import { notify } from "@/lib/notifications";
import { suspensionNotice } from "@/lib/suspension-notice";

/**
 * 이용 정지 통지를 보낸다 (이용약관 '이용 제한': 사유·기간·이의신청 방법).
 * 정지된 회원은 로그인할 수 없어 알림을 못 보므로 가입 메일이 실제 통지이고, 알림은 정지가 끝난 뒤 볼 기록으로 남긴다.
 * 어느 단계가 실패해도 예외를 던지지 않는다(정지 처리를 막지 않는다). 메일을 보냈는지 돌려주고, 결과를 관리자 기록(admin_actions)에 남긴다.
 */
export async function sendSuspensionNotice(
  adminId: string,
  { targetId, email, days, reason, until }: { targetId: string; email: string; days: number; reason: string; until: Date },
) {
  const notice = suspensionNotice({ reason, days, until, contactEmail: companyEmail() });
  await notify(targetId, { type: "system", ...notice.notification });
  let mailed = false;
  try {
    await sendMail({
      to: email,
      ...notice.mail,
      actionLabel: "이용약관 보기",
      actionUrl: new URL("/policy/terms", process.env.BETTER_AUTH_URL || "https://areun.ai").href,
    });
    mailed = true;
  } catch (err) {
    console.error("[suspend:mail]", targetId, err instanceof Error ? err.message : err);
  }
  try {
    await db.insert(adminActions).values({
      adminId,
      targetType: "user",
      targetId,
      action: "이용 정지",
      note: `${notice.period} · ${mailed ? "통지 메일 발송" : "통지 메일 발송 실패(직접 보내야 함)"} · ${reason}`.slice(0, 500),
    });
  } catch (err) {
    console.error("[suspend:log]", targetId, err);
  }
  return mailed;
}
