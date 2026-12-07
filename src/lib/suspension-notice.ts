import { APPEAL_DAYS, APPEAL_REPLY_DAYS } from "@/components/legal/policies/types";
import { PERMANENT_SUSPEND_DAYS } from "@/lib/actions/admin-options";
import { APP_NAME, POINT_NAME } from "@/lib/config";

/*
 * 이용 정지 통지 문구. 이용약관 '이용 제한'이 약속한 사유·기간·이의신청 방법을 담는다 (DB 접근 없음).
 * 정지하면 세션이 지워져 앱 알림을 볼 수 없으므로 가입 메일로 보내고, 같은 내용을 알림에도 남긴다(lib/actions/admin-core.ts suspendAccount).
 */

export type SuspensionNoticeInput = {
  /** 관리자가 고른 사유 유형과 상세 사유 */
  reason: string;
  /** 정지 기간(일). PERMANENT_SUSPEND_DAYS 이상이면 영구 정지 */
  days: number;
  until: Date;
  /** 이의신청을 받는 주소(companyEmail()). 설정하지 않은 환경에서는 null */
  contactEmail: string | null;
};

const untilFormat = new Intl.DateTimeFormat("ko-KR", {
  timeZone: "Asia/Seoul",
  year: "numeric",
  month: "long",
  day: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  hour12: false,
});

export const SUSPENSION_NOTICE_TITLE = "계정 이용이 정지되었어요";

/** "7일 (2026년 12월 14일 15:30까지, 한국 시간)" 또는 "영구 정지" */
export function suspensionPeriod(days: number, until: Date) {
  return days >= PERMANENT_SUSPEND_DAYS ? "영구 정지" : `${days}일 (${untilFormat.format(until)}까지, 한국 시간)`;
}

export function suspensionNotice({ reason, days, until, contactEmail }: SuspensionNoticeInput) {
  const permanent = days >= PERMANENT_SUSPEND_DAYS;
  const period = suspensionPeriod(days, until);
  const to = contactEmail ? `이메일(${contactEmail})` : `${APP_NAME} 문의 이메일`;
  const appeal = `이 안내를 받은 날부터 ${APPEAL_DAYS}일 안에 ${to}로 이의를 신청할 수 있어요. 가입한 이메일과 이의 내용을 적어 보내 주시면 받은 날부터 ${APPEAL_REPLY_DAYS}일 안에 검토 결과를 알려 드려요.`;
  const effect = permanent
    ? `영구 이용 정지로 이용계약이 끝나요. 남은 유료 ${POINT_NAME}은 이용약관 '청약철회와 환불' 조항에 따라 환불해 드리니 같은 주소로 신청해 주세요.`
    : `정지 기간에는 로그인할 수 없고 ${POINT_NAME}을 쓰거나 결제할 수 없어요. 기간이 끝나면 다시 이용할 수 있어요.`;
  return {
    period,
    mail: {
      subject: `[${APP_NAME}] ${SUSPENSION_NOTICE_TITLE}`,
      heading: SUSPENSION_NOTICE_TITLE,
      body: [
        `${APP_NAME} 이용약관과 운영 정책에 따라 회원님의 계정 이용을 정지했어요.`,
        "",
        `사유: ${reason}`,
        `기간: ${period}`,
        "",
        effect,
        "",
        `이의신청: ${appeal}`,
      ].join("\n"),
      footer: "이용약관에 따라 이용 제한 사실을 알려 드리는 메일이에요.",
    },
    // 알림 본문은 300자에서 잘린다. 기간과 이의신청 방법을 앞에 두고 길이가 정해지지 않은 사유를 뒤에 둔다.
    notification: {
      title: SUSPENSION_NOTICE_TITLE,
      body: `기간: ${period} · 이의신청: 통지받은 날부터 ${APPEAL_DAYS}일 안에 ${to} · 사유: ${reason}`,
    },
  };
}
