import assert from "node:assert/strict";
import { test } from "node:test";
import { findPolicy, findPreviousPolicy } from "./index";
import { terms as overhaulTerms } from "./previous/terms-2026-12-07";
import { terms as flatPriceTerms } from "./previous/terms-2026-12-30";
import { ADULT_VIEW_EFFECTIVE_DATE, effectiveDateLabel, FLAT_PRICE_TERMS_DATE, OVERHAUL_EFFECTIVE_DATE, PROMOTION_EFFECTIVE_DATE } from "./types";

test("이용약관과 제작자 운영 정책은 같은 날 바뀌고, 직전 시행본은 별도로 남는다", () => {
  for (const slug of ["terms", "creator"]) {
    const next = findPolicy(slug);
    const previous = findPreviousPolicy(slug);
    assert.ok(next && previous);
    assert.equal(next.effectiveDate, PROMOTION_EFFECTIVE_DATE);
    assert.equal(previous.effectiveDate, slug === "terms" ? ADULT_VIEW_EFFECTIVE_DATE : OVERHAUL_EFFECTIVE_DATE);
    const changed = next.sections.filter((s, i) => JSON.stringify(s) !== JSON.stringify(previous.sections[i]));
    assert.deepEqual(changed.map((s) => s.title), [slug === "terms" ? "게시물과 AI 생성물의 권리" : "회사의 약속"]);
    const scope = changed[0].blocks.flat().join(" ");
    assert.match(scope, /전체 공개된 동안/);
    assert.match(scope, /별도 동의 없이 작품명/);
    assert.match(scope, /SNS 게시물과 유료 광고/);
    assert.doesNotMatch(JSON.stringify(previous.sections), /별도 동의 없이 작품명/);
  }
  assert.match(JSON.stringify(findPreviousPolicy("terms")), /서비스 밖에서 쓸 때는 미리 동의를 받아요/);
  assert.match(JSON.stringify(findPreviousPolicy("creator")), /서비스 안에서 노출·홍보하는 범위에서만/);
});

test("제17조는 비공개 정보와 대화를 제외하고, 상품화는 별도 합의를 유지한다", () => {
  const terms = findPolicy("terms")!.sections[16];
  const creator = findPolicy("creator")!.sections[3];
  assert.equal(terms.title, "게시물과 AI 생성물의 권리");
  assert.match(terms.blocks.join(" "), /링크로만 공개한 작품, 비공개 작품과 설정, 이용자가 나눈 대화는 외부 홍보에 쓰지 않아요/);
  assert.match(creator.blocks.flat().join(" "), /다른 작품이나 상품을 만들거나 .*제작자와 따로 합의/);
});

test("외부 홍보 개정으로 유료 크라운의 유효기간과 환불 기산일을 옮기지 않는다", () => {
  const note = findPolicy("terms")!.addenda!.join(" ");
  const base = effectiveDateLabel(OVERHAUL_EFFECTIVE_DATE);
  assert.ok(note.includes(`${base} 전에 충전한 유료 크라운은 ${base}에 충전한 것으로 보고`));
  assert.ok(!note.includes(effectiveDateLabel(PROMOTION_EFFECTIVE_DATE)));
});

test("2026-12-30 이용약관은 답변 뒤 차감 문장 하나만 지우고, 유료 크라운 기산일은 그대로 둔다", () => {
  const applied = flatPriceTerms;
  assert.equal(applied.effectiveDate, FLAT_PRICE_TERMS_DATE);
  const sentence = " 답변이 모델별 기본 분량보다 길면 넘은 분량만큼 답변이 끝난 뒤 더 차감될 수 있어요.";
  const before = JSON.stringify(overhaulTerms.sections);
  assert.equal(before.split(sentence).length, 2);
  assert.equal(JSON.stringify(applied.sections), before.replace(sentence, ""));
  assert.doesNotMatch(JSON.stringify(findPolicy("terms")), /끝난 뒤 더 차감/);
  assert.deepEqual(applied.addenda, findPolicy("terms")!.addenda);
});
