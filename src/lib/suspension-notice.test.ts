import assert from "node:assert/strict";
import { test } from "node:test";
import { APPEAL_DAYS, APPEAL_REPLY_DAYS } from "@/components/legal/policies/types";
import { PERMANENT_SUSPEND_DAYS, SUSPEND_DAYS } from "@/lib/actions/admin-options";
import { suspensionNotice, suspensionPeriod } from "@/lib/suspension-notice";

/*
 * 이용약관 '이용 제한'이 약속한 통지 내용: 사유, 기간, 이의신청 방법(통지받은 날부터 APPEAL_DAYS일 안에 문의 메일로, 회사는 APPEAL_REPLY_DAYS일 안에 답변).
 */

// 2026-12-14 15:30 KST
const until = new Date("2026-12-14T06:30:00.000Z");
const base = { reason: "괴롭힘·비방 - 다른 이용자에게 반복적으로 욕설", days: 7, until, contactEmail: "support@areun.ai" };

test("기간을 정한 정지는 일수와 끝나는 한국 시각을, 영구 정지는 '영구 정지'를 적는다", () => {
  assert.equal(suspensionPeriod(7, until), "7일 (2026년 12월 14일 15:30까지, 한국 시간)");
  assert.equal(suspensionPeriod(PERMANENT_SUSPEND_DAYS, until), "영구 정지");
  // 관리자 화면에서 고를 수 있는 가장 긴 기간이 영구 정지다.
  assert.equal(SUSPEND_DAYS.at(-1), PERMANENT_SUSPEND_DAYS);
  assert.equal(suspensionPeriod(365, until).startsWith("365일 ("), true);
});

test("통지 메일은 사유·기간·이의신청 방법(기간·주소·답변 기한)을 모두 담는다", () => {
  const { mail, period } = suspensionNotice(base);
  assert.equal(period, "7일 (2026년 12월 14일 15:30까지, 한국 시간)");
  assert.equal(mail.subject, "[아른] 계정 이용이 정지되었어요");
  assert.equal(mail.heading, "계정 이용이 정지되었어요");
  const lines = mail.body.split("\n");
  assert.ok(lines.includes(`사유: ${base.reason}`));
  assert.ok(lines.includes(`기간: ${period}`));
  const appeal = lines.find((line) => line.startsWith("이의신청: "));
  assert.ok(appeal, "이의신청 안내가 있어야 한다");
  assert.ok(appeal.includes(`${APPEAL_DAYS}일 안에 이메일(support@areun.ai)로`));
  assert.ok(appeal.includes(`${APPEAL_REPLY_DAYS}일 안에 검토 결과`));
  assert.ok(mail.body.includes("정지 기간에는 로그인할 수 없고"));
  // 기본 꼬리말('본인이 요청하지 않았다면…')은 통지에 맞지 않아 바꾼다.
  assert.ok(mail.footer.includes("이용 제한 사실을 알려 드리는 메일"));
});

test("영구 정지 통지는 이용계약 종료와 남은 유료 크라운 환불을 안내한다", () => {
  const { mail, notification } = suspensionNotice({ ...base, days: PERMANENT_SUSPEND_DAYS });
  assert.ok(mail.body.includes("기간: 영구 정지"));
  assert.ok(mail.body.includes("영구 이용 정지로 이용계약이 끝나요"));
  assert.ok(mail.body.includes("남은 유료 크라운은 이용약관 '청약철회와 환불' 조항에 따라 환불"));
  assert.ok(!mail.body.includes("기간이 끝나면 다시 이용할 수 있어요"));
  assert.ok(notification.body.startsWith("기간: 영구 정지"));
});

test("알림은 300자에서 잘려도 기간과 이의신청 방법이 남도록 사유를 맨 뒤에 둔다", () => {
  const { notification } = suspensionNotice({ ...base, reason: "가".repeat(200) });
  assert.equal(notification.title, "계정 이용이 정지되었어요");
  const kept = notification.body.slice(0, 300);
  assert.ok(kept.includes("기간: 7일"));
  assert.ok(kept.includes(`이의신청: 통지받은 날부터 ${APPEAL_DAYS}일 안에 이메일(support@areun.ai)`));
  assert.ok(notification.body.indexOf("사유: ") > notification.body.indexOf("이의신청: "));
});

test("문의 주소를 설정하지 않은 환경에서도 이의신청 기간과 답변 기한은 안내한다", () => {
  const { mail } = suspensionNotice({ ...base, contactEmail: null });
  assert.ok(mail.body.includes(`${APPEAL_DAYS}일 안에 아른 문의 이메일로`));
  assert.ok(mail.body.includes(`${APPEAL_REPLY_DAYS}일 안에`));
});
