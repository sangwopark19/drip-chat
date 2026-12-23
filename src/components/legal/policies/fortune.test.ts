import assert from "node:assert/strict";
import { test } from "node:test";
import { findPolicy, findPreviousPolicy } from "./index";
import { AD_MEASUREMENT_EFFECTIVE_DATE, FORTUNE_EFFECTIVE_DATE, POLICY_EFFECTIVE_DATE } from "./types";

const text = (value: unknown) => JSON.stringify(value);
const section = (slug: string, title: string) => text(findPolicy(slug)!.sections.find((s) => s.title === title));

test("세 문서는 새해 운세 개정일에 함께 바뀌고, 그때까지 적용되는 문서는 개정 전 문서로 남는다", () => {
  const before = { privacy: AD_MEASUREMENT_EFFECTIVE_DATE, cookies: AD_MEASUREMENT_EFFECTIVE_DATE, marketing: POLICY_EFFECTIVE_DATE };
  for (const [slug, date] of Object.entries(before)) {
    const next = findPolicy(slug)!;
    const previous = findPreviousPolicy(slug)!;
    assert.equal(next.effectiveDate, FORTUNE_EFFECTIVE_DATE);
    assert.equal(previous.effectiveDate, date);
    assert.match(text(next.sections), /운세/);
    assert.doesNotMatch(text(previous.sections), /운세|사주/);
    assert.equal(next.intro, previous.intro);
    // 조 번호가 밀리지 않게 섹션은 그대로 두고 문장만 바꾼다.
    assert.deepEqual(next.sections.map((s) => s.title), previous.sections.map((s) => s.title));
  }
});

test("새해 운세 개정으로 바뀐 곳은 정해 둔 섹션뿐이다", () => {
  const changed = (slug: string) => {
    const previous = findPreviousPolicy(slug)!;
    return findPolicy(slug)!.sections.filter((s, i) => text(s) !== text(previous.sections[i])).map((s) => s.title);
  };
  assert.deepEqual(changed("privacy"), [
    "수집하는 개인정보 항목", "개인정보의 이용 목적", "개인정보의 국외 이전", "회원의 권리와 행사 방법", "행태정보의 수집·이용과 거부", "방침의 변경",
  ]);
  assert.deepEqual(changed("cookies"), ["사용하는 쿠키와 저장소"]);
  assert.deepEqual(changed("marketing"), ["이용 목적", "이용 항목"]);
});

test("저장하지 않은 입력, 남는 결과 값, 지우는 곳을 사실대로 적는다", () => {
  const items = section("privacy", "수집하는 개인정보 항목");
  assert.match(items, /저장을 누르지 않으면 회사 서버에 남기지 않아요/);
  assert.match(items, /띠, 오행, 별자리, 고른 고민 주제 같은 결과 값은 행동 기록에 남아요/);
  assert.match(section("privacy", "회원의 권리와 행사 방법"), /마이페이지 > 내 사주에서 보고 지울 수 있어요. 지우면 태어난 시각도 함께 지워져요/);
  assert.match(section("privacy", "개인정보의 국외 이전"), /생년월일 원본은 보내지 않아요\). 회원 계정 정보는 보내지 않아요/);
  assert.match(section("cookies", "사용하는 쿠키와 저장소"), /areun-fortune".*areun-fortune-carry"/);
});
