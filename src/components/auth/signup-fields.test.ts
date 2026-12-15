import assert from "node:assert/strict";
import { test } from "node:test";
import { EMPTY_CONSENTS } from "@/lib/social-auth-shared";
import { changeConsent, validateSignup } from "./signup-fields";

const consents = changeConsent(EMPTY_CONSENTS, "required", true);

test("필수 일괄 동의는 선택을 바꾸지 않고 마케팅 해제 시 야간 수신도 해제한다", () => {
  assert.deepEqual(consents, { age: true, terms: true, privacy: true, marketing: false, night: false });
  const both = changeConsent(changeConsent(consents, "marketing", true), "night", true);
  assert.deepEqual(changeConsent(both, "required", false), { ...EMPTY_CONSENTS, marketing: true, night: true });
  assert.deepEqual(changeConsent(both, "marketing", false), consents);
  assert.equal(EMPTY_CONSENTS.age, false);
});

test("가입은 필수 세 항목과 유효한 입력만 통과한다. 잘못된 항목은 화면 순서대로 안내한다", () => {
  const valid = { name: "첫 방문", email: " reader+test@example.test ", password: "abcdefgh", consents };
  assert.deepEqual(validateSignup(valid), {});
  for (const key of ["age", "terms", "privacy"] as const) {
    assert.ok(validateSignup({ ...valid, consents: { ...consents, [key]: false } }).consents);
  }
  assert.deepEqual(Object.keys(validateSignup({ name: " ", email: "test@", password: "", consents: EMPTY_CONSENTS })),
    ["name", "email", "password", "consents"]);
  assert.ok(validateSignup({ ...valid, name: "가".repeat(21) }).name);
  assert.ok(validateSignup({ ...valid, email: "user..name@example.com" }).email);
  assert.ok(validateSignup({ ...valid, password: "1234567" }).password);
  assert.ok(validateSignup({ ...valid, password: "a".repeat(129) }).password);
});
