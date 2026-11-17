import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { POLICIES, policyView, type Policy, type PolicyBlock } from "@/components/legal/policies";

/*
 * 성인 콘텐츠를 숨기는 동안의 정책 문구(policyView). 카드사 심사에서 성인 서비스로 읽히지 않도록
 * 숨김 상태 문서에 성인 관련 표현이 남지 않는지, 바꿀 글이 원문과 어긋나 조용히 무시되지 않는지 확인한다.
 * 실행: pnpm test
 */

function blockTexts(block: PolicyBlock): string[] {
  if (typeof block === "string") return [block];
  if (Array.isArray(block)) return block;
  return [...block.head, ...block.rows.flat()];
}

function allTexts(policy: Policy): string[] {
  return [policy.title, policy.summary, policy.intro ?? "", ...policy.sections.flatMap((s) => [s.title, ...s.blocks.flatMap(blockTexts)])];
}

/** 숨김 상태에서 남으면 안 되는 표현 (이용약관의 '만 19세 미만 미성년자 결제 취소'는 민법 규정이라 대상이 아니다) */
const ADULT_WORDS = ["성인", "세이프티", "19금", "청소년유해", "청소년 이용 불가"];

describe("성인 콘텐츠 숨김 중 정책 문구", () => {
  for (const policy of POLICIES) {
    it(`${policy.title}: 숨김 상태 문서에 성인 관련 표현이 없다`, () => {
      const leftovers = allTexts(policyView(policy, false)).filter((t) => ADULT_WORDS.some((w) => t.includes(w)));
      assert.deepEqual(leftovers, []);
    });
  }

  it("바꿀 조항 제목과 글이 모두 원문에 있다 (원문을 고치면 숨김 문구도 함께 고친다)", () => {
    for (const policy of POLICIES) {
      const { sections = {}, text = {} } = policy.adultHidden ?? {};
      const titles = new Set(policy.sections.map((s) => s.title));
      const texts = new Set(allTexts(policy));
      for (const title of Object.keys(sections)) assert.ok(titles.has(title), `${policy.slug}: 조항 '${title}'이 원문에 없다`);
      for (const value of Object.keys(text)) assert.ok(texts.has(value), `${policy.slug}: 글 '${value}'이 원문에 없다`);
    }
  });

  it("노출 중에는 원문 그대로이고, 숨김 상태는 조항을 바꾸거나 빼고 표 행 수를 유지한다", () => {
    for (const policy of POLICIES) assert.equal(policyView(policy, true), policy);
    const youth = POLICIES.find((p) => p.slug === "youth")!;
    const hiddenYouth = policyView(youth, false);
    assert.equal(hiddenYouth.sections.length, youth.sections.length - 1);
    assert.ok(!hiddenYouth.sections.some((s) => s.title === "성인 인증"));
    const creation = POLICIES.find((p) => p.slug === "character-creation")!;
    const table = (p: Policy) => p.sections.find((s) => s.title === "등록 심사")!.blocks.find((b) => typeof b === "object" && !Array.isArray(b));
    const before = table(creation) as { rows: string[][] };
    const after = table(policyView(creation, false)) as { rows: string[][] };
    assert.equal(after.rows.length, before.rows.length);
    assert.deepEqual(after.rows[2], ["선정성·폭력성", "성적인 내용이나 강한 폭력 묘사가 중심이 아닌지"]);
  });
});
