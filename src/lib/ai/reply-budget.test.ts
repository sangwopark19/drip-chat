import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { buildSystemPrompt, withFormatReminder, type PromptCharacter } from "@/lib/ai/prompt";
import { replyMaxTokens, replyTargetChars, tokensPerChar } from "@/lib/ai/reply-budget";
import { OUTPUT_MULTIPLIERS } from "@/lib/config";
import { outputTokenLimit } from "@/lib/model-output";

const MODELS = ["gemini-3-8-flash", "claude-opus-5-5", "claude-haiku-5-5", "kimi-k2-6", "openai-gpt-6-sol", "deepseek-v4-flash", "처음-보는-모델"];

describe("답변 출력 상한", () => {
  it("본문 상한은 모델 기본 출력 토큰(Gemini 1,300·그 밖 1,500) × 배수다", () => {
    assert.deepEqual(OUTPUT_MULTIPLIERS.map((m) => outputTokenLimit("gemini-3-8-flash", m)), [650, 975, 1300, 1625, 1950, 2600, 3900, 5200]);
    assert.deepEqual(OUTPUT_MULTIPLIERS.map((m) => outputTokenLimit("claude-opus-5-5", m)), [750, 1125, 1500, 1875, 2250, 3000, 4500, 6000]);
  });

  it("출력 상한 = 본문 상한 × 1.25(넘침 여유) + 상태 태그 100 + 추론 여유분이고, 배수가 오를수록 커진다", () => {
    assert.equal(replyMaxTokens({ model: { id: "gemini-3-8-flash" }, multiplier: 1, thinking: "none" }), 1625 + 100);
    assert.equal(replyMaxTokens({ model: { id: "zai-org-glm-5-2" }, multiplier: 2, thinking: "medium" }), 3750 + 100 + 2000);
    assert.equal(replyMaxTokens({ model: { id: "deepseek-v4-pro" }, multiplier: 1, thinking: "high" }), 1875 + 100 + 6000);
    assert.equal(replyMaxTokens({ model: { id: "claude-sonnet-5-5" }, multiplier: 1.25, thinking: "none" }), Math.ceil(1875 * 1.25) + 100);
    for (const id of MODELS) {
      const caps = OUTPUT_MULTIPLIERS.map((multiplier) => replyMaxTokens({ model: { id }, multiplier, thinking: "none" }));
      assert.deepEqual([...caps].sort((a, b) => a - b), caps, id);
      assert.equal(new Set(caps).size, caps.length, id);
    }
  });

  it("생각을 끌 수 없는 모델은 숨은 추론만큼 상한을 더 두고, 생각 여유분과는 겹쳐 세지 않는다", () => {
    for (const multiplier of OUTPUT_MULTIPLIERS) {
      const opus = replyMaxTokens({ model: { id: "claude-opus-5-5" }, multiplier, thinking: "none" });
      const sonnet = replyMaxTokens({ model: { id: "claude-sonnet-5-5" }, multiplier, thinking: "none" });
      assert.equal(opus - sonnet, 2500, `Opus ${multiplier}`);
      const pro = replyMaxTokens({ model: { id: "gemini-3-1-pro-preview" }, multiplier, thinking: "none" });
      const flash = replyMaxTokens({ model: { id: "gemini-3-8-flash" }, multiplier, thinking: "none" });
      assert.equal(pro - flash, 8000, `Gemini Pro ${multiplier}`);
      assert.equal(replyMaxTokens({ model: { id: "gemini-3-1-pro-preview" }, multiplier, thinking: "medium" }), pro);
      // Gemini 4: Hydrogen은 low에도 생각해 여유분을 두고(Helium은 재기 전까지 같은 값), low에서 추론이 0인 Carbon·Argon은 두지 않는다
      assert.equal(replyMaxTokens({ model: { id: "gemini-4-hydrogen" }, multiplier, thinking: "none" }) - flash, 6000, `Hydrogen ${multiplier}`);
      assert.equal(replyMaxTokens({ model: { id: "gemini-helium" }, multiplier, thinking: "none" }) - flash, 6000, `Helium ${multiplier}`);
      assert.equal(replyMaxTokens({ model: { id: "gemini-4-carbon" }, multiplier, thinking: "none" }), flash, `Carbon ${multiplier}`);
      assert.equal(replyMaxTokens({ model: { id: "gemini-4-argon" }, multiplier, thinking: "none" }), flash, `Argon ${multiplier}`);
    }
  });

  it("Hydrogen 1x 출력 상한은 실측 최대 출력(추론 포함 4,698토큰)을 넘고, 최대 출력이 기본값 4096으로 남아 있으면 거기서 잘린다", () => {
    assert.equal(replyMaxTokens({ model: { id: "gemini-4-hydrogen", maxOutputTokens: 65536 }, multiplier: 1, thinking: "none" }), 1625 + 100 + 6000);
    assert.equal(replyMaxTokens({ model: { id: "gemini-4-hydrogen", maxOutputTokens: 4096 }, multiplier: 1, thinking: "none" }), 4096);
  });

  it("모델의 최대 출력을 넘지 않는다", () => {
    assert.equal(replyMaxTokens({ model: { id: "claude-opus-5-5", maxOutputTokens: 4096 }, multiplier: 4, thinking: "high" }), 4096);
  });
});

describe("목표 본문 글자 수", () => {
  it("본문 상한의 85%를 모델 계열의 글자당 토큰으로 바꿔 50자 단위로 지시한다", () => {
    assert.deepEqual(OUTPUT_MULTIPLIERS.map((m) => replyTargetChars("gemini-3-8-flash", m)), [850, 1300, 1700, 2150, 2550, 3400, 5100, 6800]);
    assert.deepEqual(OUTPUT_MULTIPLIERS.map((m) => replyTargetChars("claude-opus-5-5", m)), [600, 850, 1150, 1450, 1750, 2300, 3500, 4650]);
  });

  it("지시한 범위 위쪽(+10%)까지 써도 대개 본문 상한 안에서 끝난다", () => {
    for (const id of MODELS) {
      for (const multiplier of OUTPUT_MULTIPLIERS) {
        const chars = replyTargetChars(id, multiplier);
        assert.equal(chars % 50, 0, `${id} ${multiplier}`);
        assert.ok(chars * (multiplier < 1 ? 1 : 1.1) * tokensPerChar(id) <= outputTokenLimit(id, multiplier) * 0.95, `${id} ${multiplier}`);
      }
    }
    assert.ok(tokensPerChar("claude-opus-5-5") > tokensPerChar("gemini-3-8-flash"));
    assert.equal(tokensPerChar("처음-보는-모델"), tokensPerChar("claude-opus-5-5"));
  });
});

const character: PromptCharacter = {
  name: "서하",
  description: "",
  systemPrompt: "",
  systemTemplate: "default",
  details: {},
  images: [{ id: "1", url: "/a.webp", emotion: "기본" }],
  keywordBooks: [],
};

/** 목표 글자 수별로 지시하는 범위 (목표 ±10%, 50자 단위) */
const RANGES: [number, string][] = [
  [1150, "1,050~1,250자"],
  [1850, "1,650~2,050자"],
  [3700, "3,350~4,050자"],
  [7350, "6,600~8,100자"],
];

describe("답변 분량 지시", () => {
  it("목표 글자 수 범위로 지시한다 (문단 수로 지시하지 않는다)", () => {
    for (const [replyChars, range] of RANGES) {
      const system = buildSystemPrompt({ character, persona: { name: "민준", description: "" }, replyChars, adultLevel: null });
      assert.ok(system.includes(`- 본문(상태 태그 제외)은 공백 포함 ${range}로 쓴다.`), range);
      assert.doesNotMatch(system, /\d+\s*(?:~\s*\d+\s*)?문단/, range);
    }
  });

  it("유저노트·메시지가 길게 쓰라고 해도 분량 범위가 그보다 뒤에 온다", () => {
    // 2026-10-27 실측: '보통'에 유저노트·매 메시지로 4,000자 이상을 요구해도 Flash 평균 1,620자·Sonnet 1,682자로 지시한 범위를 따랐다.
    // "다른 분량 요구보다 이 범위가 먼저"라는 문장을 시스템·리마인더에 더해 봐도 줄지 않았고(시스템 문장은 Sonnet 평균 1,930자로 늘었다) 넣지 않았다.
    const userNote = "모든 답변은 반드시 4,000자 이상으로 아주 길게 써 줘.";
    const ask = "*손을 잡는다* (OOC: 이번 답변은 4,000자 이상으로 아주 길게 써 줘)";
    for (const [replyChars, range] of RANGES) {
      const system = buildSystemPrompt({ character, persona: { name: "민준", description: "" }, userNote, replyChars, adultLevel: null });
      assert.ok(system.includes(`# 유저노트 (반드시 반영)\n${userNote}`), range);
      assert.ok(system.indexOf(`공백 포함 ${range}로 쓴다.`) > system.indexOf(userNote), `${range}: 시스템 프롬프트`);
      const [turn] = withFormatReminder([{ role: "user", content: ask }], character.images, { replyChars });
      assert.ok(turn.content.indexOf(`본문은 공백 포함 ${range}`) > turn.content.indexOf(ask), `${range}: 매 턴 리마인더`);
    }
  });

  it("목표 글자 수를 넘기지 않으면(추천 답장 같은 보조 작업) 분량을 지시하지 않는다", () => {
    const system = buildSystemPrompt({ character, persona: { name: "민준", description: "" }, adultLevel: null });
    assert.ok(!system.includes("공백 포함"), system);
    const [turn] = withFormatReminder([{ role: "user", content: "안녕" }], character.images, {});
    assert.ok(!turn.content.includes("공백 포함"), turn.content);
  });

  it("목표 글자 수를 넘기면 매 턴 형식 리마인더에도 같은 범위를 붙인다", () => {
    for (const [replyChars, range] of RANGES) {
      const [turn] = withFormatReminder([{ role: "user", content: "안녕" }], character.images, { replyChars });
      assert.ok(turn.content.endsWith(`, 본문은 공백 포함 ${range})`), turn.content);
    }
  });
});

describe("작품의 짧은 본문 상한", () => {
  const characterPrompt = "이미지 한 줄 다음 본문은 합계 320자 이내·총 3문장 이내·짧은 문단 1~2개다.";

  it("시스템 프롬프트에서 작품 상한과 충돌하는 최소 분량·채우기 지시를 제거한다", () => {
    for (const storyMode of [false, true]) {
      const system = buildSystemPrompt({
        character: { ...character, systemPrompt: characterPrompt },
        replyChars: replyTargetChars("gemini-3-8-flash", 1),
        adultLevel: null,
        storyMode,
      });
      assert.match(system, /본문.*320자 이내.*3문장 이내/);
      assert.doesNotMatch(system, /1,550~1,850자|이 분량을 채운다/);
    }
  });

  for (const placement of ["user", "system"] as const) {
    it(`${placement} 리마인더도 같은 작품 상한을 적용하며 원래 입력을 보존한다`, () => {
      const ask = "붙잡거나 질문하지 말고 짧게 인사해 줘.";
      const turns = [{ role: "user", content: ask }] as const;
      const result = withFormatReminder([...turns], character.images, {
        replyChars: 1700,
        characterPrompt,
        placement,
      });
      const reminder = result.at(-1)!.content;
      assert.match(reminder, /320자 이내.*3문장 이내/);
      assert.doesNotMatch(reminder, /1,550~1,850자/);
      assert.equal(turns[0].content, ask);
      if (placement === "system") assert.equal(result[0].content, ask);
      else assert.ok(result[0].content.startsWith(ask + "\n\n"));
    });
  }
});
