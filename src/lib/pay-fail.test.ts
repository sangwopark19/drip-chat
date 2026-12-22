import assert from "node:assert/strict";
import { test } from "node:test";
import { failReasonText, isKnownFailCode, payFailNotice } from "./pay-fail";

test("토스가 메시지로만 알려 준 이유를 우리 안내 앞에 보여 준다", () => {
  const told = payFailNotice("PAY_PROCESS_ABORTED", "PAY_PROCESS_ABORTED: 이 카드는 사용할 수 없습니다");
  assert.equal(told.title, "결제가 중단됐어요");
  assert.equal(told.description, "이 카드는 사용할 수 없습니다. 같은 문제가 계속되면 다른 카드나 결제수단으로 결제해 주세요.");
  assert.match(payFailNotice("REJECT_CARD_COMPANY", "REJECT_CARD_COMPANY: 결제 승인이 거절되었습니다.").description, /^결제 승인이 거절되었습니다\. 카드 정보/);
  // 다시 로그인하느라 메시지를 잃었거나 주문이 다른 이유로 닫혔으면 우리 안내만 보여 준다.
  for (const reason of [null, "PAY_PROCESS_ABORTED", "PAY_PROCESS_ABORTED: ", "REJECT_CARD_COMPANY: 다른 이유"]) {
    assert.equal(payFailNotice("PAY_PROCESS_ABORTED", reason).description, "같은 문제가 계속되면 다른 카드나 결제수단으로 결제해 주세요.");
  }
  assert.equal(told.canceled, false);
});

test("취소는 결제사 메시지 없이 안내하고, 모르는 코드는 주문에 남은 이유를 보여 준다", () => {
  for (const code of ["PAY_PROCESS_CANCELED", "USER_CANCEL", "9000", "9121"]) {
    const notice = payFailNotice(code, `${code}: 사용자가 결제를 취소하였습니다`);
    assert.equal(notice.canceled, true);
    assert.doesNotMatch(notice.description, /하였습니다/);
  }
  assert.equal(payFailNotice("PROVIDER_STATUS_UNHEALTHY", "PROVIDER_STATUS_UNHEALTHY: 다른 결제수단을 선택해 주세요.").description, "다른 결제수단을 선택해 주세요.");
  assert.match(payFailNotice("", null).description, /결제 내역을 확인/);
  assert.equal(isKnownFailCode("toString"), false);
  assert.equal(failReasonText("한도를 넘었어요"), "한도를 넘었어요");
});
