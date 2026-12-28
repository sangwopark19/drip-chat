import assert from "node:assert/strict";
import { test } from "node:test";
import { cookies as cookiesBefore } from "./previous/cookies-2026-12-11";
import { cookies as cookiesAfter } from "./previous/cookies-2026-12-21";
import { privacy as privacyBefore } from "./previous/privacy-2026-12-11";
import { privacy as privacyAfter } from "./previous/privacy-2026-12-21";
import { AD_MEASUREMENT_EFFECTIVE_DATE, type Policy } from "./types";

// 새해 운세 개정 뒤로는 두 시행본이 모두 보존본이다. 보존본의 문장이 바뀌지 않았는지 계속 확인한다.
const AFTER: Record<string, Policy> = { privacy: privacyAfter, cookies: cookiesAfter };
const BEFORE: Record<string, Policy> = { privacy: privacyBefore, cookies: cookiesBefore };
const findPolicy = (slug: string) => AFTER[slug];
const findPreviousPolicy = (slug: string) => BEFORE[slug];

const text = (value: unknown) => JSON.stringify(value);

test("개인정보처리방침과 쿠키 정책은 같은 날 바뀌고, 직전 시행본(2026-12-11)은 별도로 남는다", () => {
  for (const slug of ["privacy", "cookies"]) {
    const next = findPolicy(slug);
    const previous = findPreviousPolicy(slug);
    assert.equal(next.effectiveDate, AD_MEASUREMENT_EFFECTIVE_DATE);
    assert.equal(previous.effectiveDate, "2026-12-11");
    assert.match(text(next.sections), /Meta/);
    assert.doesNotMatch(text(previous.sections), /Meta/);
    // 조 번호가 밀리지 않게 섹션은 그대로 두고 문장만 바꾼다.
    assert.deepEqual(next.sections.map((s) => s.title), previous.sections.map((s) => s.title));
  }
});

test("개정 전 문서는 외부 광고 사업자를 쓰지 않는다는 문장을 그대로 보존한다", () => {
  assert.match(text(findPreviousPolicy("cookies")), /외부 분석·광고 사업자의 쿠키나 픽셀은 쓰지 않아요/);
  assert.match(text(findPreviousPolicy("privacy")), /광고 사업자 등 제3자에게 제공하지 않아요/);
  assert.doesNotMatch(text(findPolicy("cookies")), /쿠키나 픽셀은 쓰지 않아요/);
  assert.doesNotMatch(text(findPolicy("privacy")), /광고 사업자 등 제3자에게 제공하지 않아요/);
});

test("방침에서 바뀐 곳은 광고 측정 네 곳과 토스페이먼츠의 위탁 업무뿐이다", () => {
  const next = findPolicy("privacy");
  const previous = findPreviousPolicy("privacy");
  const changed = next.sections.filter((s, i) => text(s) !== text(previous.sections[i])).map((s) => s.title);
  assert.deepEqual(changed, ["수집하는 개인정보 항목", "개인정보 처리 위탁", "개인정보의 국외 이전", "쿠키의 사용", "행태정보의 수집·이용과 거부"]);
  // 위탁 표는 심사 계정 테스트로 적혀 있던 토스페이먼츠 한 줄만 바뀌었다.
  const consignment = (policy: typeof next) => text(policy.sections.find((s) => s.title === "개인정보 처리 위탁"));
  assert.equal(consignment(next), consignment(previous).replace("심사 계정의 일반결제 테스트와 결제 취소 처리", "결제 처리와 결제 수단 인증, 결제 취소 처리"));
  assert.equal(next.intro, previous.intro);
});

test("쿠키 정책에서 바뀐 곳은 '사용하는 쿠키와 저장소' 한 곳뿐이다", () => {
  const next = findPolicy("cookies");
  const previous = findPreviousPolicy("cookies");
  const changed = next.sections.filter((s, i) => text(s) !== text(previous.sections[i])).map((s) => s.title);
  assert.deepEqual(changed, ["사용하는 쿠키와 저장소"]);
  assert.match(text(next), /_fbp, _fbc\(Meta\), _gcl_au, _gcl_aw 등 _gcl_\*\(Google\)/);
});
