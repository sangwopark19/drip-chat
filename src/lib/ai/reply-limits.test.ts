import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { characterReplyLimits } from "@/lib/ai/reply-limits";

describe("작품의 명시적 응답 상한", () => {
  it("윤재헌의 자수·문장 상한을 반올림하거나 목표 분량으로 바꾸지 않는다", () => {
    assert.deepEqual(
      characterReplyLimits("이미지 한 줄 다음 본문은 합계 320자 이내·총 3문장 이내·짧은 문단 1~2개다.", 1700),
      { maxChars: 320, maxSentences: 3 },
    );
  });

  it("최대·이하 표기와 천 단위 구분을 읽고, 여러 상한 중 더 짧은 값을 지킨다", () => {
    assert.deepEqual(characterReplyLimits("본문은 1,000자 이하. 각 응답은 최대 250글자, 최대 2문장.", 1700), {
      maxChars: 250, maxSentences: 2,
    });
  });

  it("세계관 수치·최소 분량·예시 사용자 발화·부정한 상한을 자동 적용하지 않는다", () => {
    for (const prompt of [
      "메모는 100자 이내. 등장인물은 최대 2명.",
      "본문에 인용하는 편지는 100자 이내.",
      "응답에는 메모를 넣는다. 메모는 100자 이내.",
      "본문은 300자 이상으로 쓴다.",
      "사용자: 답변은 100자 이내로 해 줘.",
      "답변은 300자 이내로 제한하지 않는다.",
      "응답은 0자 이내.",
    ]) assert.equal(characterReplyLimits(prompt, 1700), undefined, prompt);
  });

  it("플랫폼보다 큰 작품 상한이나 상한 없는 일반 작품의 목표 분량은 유지한다", () => {
    assert.equal(characterReplyLimits("본문은 최대 5,000자.", 1700), undefined);
    assert.equal(characterReplyLimits("답변은 장면과 대사를 충분히 풀어 쓴다.", 1700), undefined);
  });

  it("문장 상한만 있어도 채워야 하는 최소 자수를 만들지 않는다", () => {
    assert.deepEqual(characterReplyLimits("각 응답은 최대 3문장.", 1700), { maxChars: 1850, maxSentences: 3 });
  });
});
