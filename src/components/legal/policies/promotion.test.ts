import assert from "node:assert/strict";
import { test } from "node:test";
import { findPolicy, findPreviousPolicy } from "./index";
import { effectiveDateLabel, OVERHAUL_EFFECTIVE_DATE, PROMOTION_EFFECTIVE_DATE } from "./types";

test("이용약관과 제작자 운영 정책은 같은 날 바뀌고, 직전 시행본은 별도로 남는다", () => {
  for (const slug of ["terms", "creator"]) {
    const next = findPolicy(slug);
    const previous = findPreviousPolicy(slug);
    assert.ok(next && previous);
    assert.equal(next.effectiveDate, PROMOTION_EFFECTIVE_DATE);
    assert.equal(previous.effectiveDate, OVERHAUL_EFFECTIVE_DATE);
    const changed = next.sections.filter((s, i) => JSON.stringify(s) !== JSON.stringify(previous.sections[i]));
    // 이용약관은 정액제(2026-12-22)로 없어진 답변 뒤 차감 문장도 함께 지웠다.
    assert.deepEqual(changed.map((s) => s.title), slug === "terms" ? ["유료 서비스와 크라운", "게시물과 AI 생성물의 권리"] : ["회사의 약속"]);
    const scope = changed.at(-1)!.blocks.flat().join(" ");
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

test("이용약관은 답변이 끝난 뒤 더 차감한다고 적지 않는다", () => {
  const paid = findPolicy("terms")!.sections.find((s) => s.title === "유료 서비스와 크라운")!;
  assert.match(paid.blocks.flat().join(" "), /크라운은 메시지를 보내거나 이미지 생성을 요청하는 때에 차감해요\. AI 응답이나 이미지가 만들어지지 않으면/);
  assert.doesNotMatch(JSON.stringify(paid), /끝난 뒤 더 차감/);
});
