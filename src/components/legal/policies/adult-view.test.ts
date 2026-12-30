import assert from "node:assert/strict";
import { test } from "node:test";
import { findPolicy, findPreviousPolicy, POLICIES } from "./index";
import { ADULT_VIEW_AFTER, ADULT_VIEW_BEFORE } from "./previous/terms-2027-01-12";
import { terms as flatPriceTerms } from "./previous/terms-2026-12-30";
import { publicCoverPolicy } from "./public-cover";
import { ADULT_VIEW_EFFECTIVE_DATE, OVERHAUL_EFFECTIVE_DATE } from "./types";

test("2027-01-12 이용약관은 '성인작 보기' 문장 하나만 고치고, 예정본에도 같은 문장이 들어간다", () => {
  const applied = findPreviousPolicy("terms")!;
  assert.equal(applied.effectiveDate, ADULT_VIEW_EFFECTIVE_DATE);
  const before = JSON.stringify(flatPriceTerms.sections);
  assert.equal(before.split(ADULT_VIEW_BEFORE).length, 2);
  assert.equal(JSON.stringify(applied.sections), before.replace(ADULT_VIEW_BEFORE, ADULT_VIEW_AFTER));
  assert.deepEqual(applied.addenda, flatPriceTerms.addenda);
  assert.ok(JSON.stringify(findPolicy("terms")!.sections).includes(ADULT_VIEW_AFTER));
});

test("청소년 보호 정책은 같은 날 한 문장만 바뀌고, 고치기 전 문서는 보존본으로 남는다", () => {
  const next = findPolicy("youth")!;
  const previous = findPreviousPolicy("youth")!;
  assert.equal(next.effectiveDate, ADULT_VIEW_EFFECTIVE_DATE);
  assert.equal(previous.effectiveDate, OVERHAUL_EFFECTIVE_DATE);
  const a = next.sections.flatMap((s) => s.blocks.flat());
  const b = previous.sections.flatMap((s) => s.blocks.flat());
  assert.equal(a.length, b.length);
  const changed = a.map((block, i) => [block, b[i]]).filter(([x, y]) => JSON.stringify(x) !== JSON.stringify(y));
  assert.equal(changed.length, 1);
  assert.match(String(changed[0][1]), /회원이 직접 '성인작 보기'를 켠 경우에만/);
  assert.match(String(changed[0][0]), /'성인작 보기'가 켜져 있는 경우에만 .*인증을 마치면 켜지고, 회원이 언제든 끌 수 있어요/);
});

test("지금 보여 주는 문서 본문에는 회원이 직접 켠다는 표현이 남지 않는다", () => {
  // 커뮤니티 가이드라인과 캐릭터 제작 정책의 옛 문장은 웹 공개 표지 기준이 바꿔 끼우며 '변경 전 문구'로만 남는다.
  const shown = [...POLICIES.map((p) => [p, false] as const), [findPreviousPolicy("terms")!, true] as const];
  for (const [policy, previous] of shown) {
    const sections = publicCoverPolicy(policy, previous)?.sections ?? policy.sections;
    assert.doesNotMatch(JSON.stringify(sections), /직접 .?성인작 보기/, policy.slug);
  }
});
