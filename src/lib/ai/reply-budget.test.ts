import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { buildSystemPrompt, withFormatReminder, type PromptCharacter } from "@/lib/ai/prompt";
import { replyMaxTokens, tokensPerChar } from "@/lib/ai/reply-budget";
import { OUTPUT_LEVELS, type OutputLevel } from "@/lib/config";

const levels = OUTPUT_LEVELS.map((l) => l.value) as OutputLevel[];

describe("답변 출력 상한", () => {
  it("단계가 오를수록 상한이 커진다", () => {
    for (const id of ["gemini-3-8-flash", "claude-opus-5-5", "deepseek-v4-flash"]) {
      const caps = levels.map((outputLevel) => replyMaxTokens({ model: { id }, outputLevel, thinking: "none" }));
      assert.deepEqual([...caps].sort((a, b) => a - b), caps, id);
      assert.equal(new Set(caps).size, caps.length, id);
    }
  });

  it("목표 글자 수를 모델 계열의 글자당 토큰으로 바꿔 넉넉히 잡는다", () => {
    for (const level of OUTPUT_LEVELS) {
      for (const id of ["gemini-3-8-flash", "claude-haiku-5-5", "kimi-k2-6", "openai-gpt-6-sol", "처음-보는-모델"]) {
        const cap = replyMaxTokens({ model: { id }, outputLevel: level.value, thinking: "none" });
        assert.ok(cap > level.chars * tokensPerChar(id) * 1.3, `${id} ${level.label}`);
      }
    }
    assert.ok(tokensPerChar("claude-opus-5-5") > tokensPerChar("gemini-3-8-flash"));
    assert.equal(tokensPerChar("처음-보는-모델"), tokensPerChar("claude-opus-5-5"));
  });

  it("생각을 끌 수 없는 모델은 숨은 추론만큼 상한을 더 둔다", () => {
    for (const outputLevel of levels) {
      const opus = replyMaxTokens({ model: { id: "claude-opus-5-5" }, outputLevel, thinking: "none" });
      const sonnet = replyMaxTokens({ model: { id: "claude-sonnet-5-5" }, outputLevel, thinking: "none" });
      assert.ok(opus > sonnet, `Opus ${outputLevel}`);
      const pro = replyMaxTokens({ model: { id: "gemini-3-1-pro-preview" }, outputLevel, thinking: "none" });
      const flash = replyMaxTokens({ model: { id: "gemini-3-8-flash" }, outputLevel, thinking: "none" });
      assert.ok(pro > flash, `Gemini Pro ${outputLevel}`);
    }
  });

  it("생각을 켜면 추론 여유분을 더하고, 숨은 추론 여유분과는 겹쳐 세지 않는다", () => {
    const off = replyMaxTokens({ model: { id: "kimi-k2-6" }, outputLevel: 2, thinking: "none" });
    assert.equal(replyMaxTokens({ model: { id: "kimi-k2-6" }, outputLevel: 2, thinking: "medium" }), off + 2000);
    const proOff = replyMaxTokens({ model: { id: "gemini-3-1-pro-preview" }, outputLevel: 2, thinking: "none" });
    const proLow = replyMaxTokens({ model: { id: "gemini-3-1-pro-preview" }, outputLevel: 2, thinking: "low" });
    assert.ok(proLow >= proOff && proLow < proOff + 2000);
  });

  it("모델의 최대 출력을 넘지 않는다", () => {
    assert.equal(replyMaxTokens({ model: { id: "claude-opus-5-5", maxOutputTokens: 4096 }, outputLevel: 4, thinking: "high" }), 4096);
  });
});

const character: PromptCharacter = {
  name: "서하",
  description: "",
  systemPrompt: "",
  details: {},
  images: [{ id: "1", url: "/a.webp", emotion: "기본" }],
  keywordBooks: [],
};

/** 단계별로 지시하는 글자 수 범위 (목표 ±10%) */
const RANGES: Record<OutputLevel, string> = { 1: "700~900자", 2: "1,350~1,650자", 3: "2,700~3,300자", 4: "4,500~5,500자" };

describe("답변 길이 지시", () => {
  it("단계마다 목표 글자 수 범위로 지시한다 (문단 수로 지시하지 않는다)", () => {
    for (const level of OUTPUT_LEVELS) {
      const system = buildSystemPrompt({ character, persona: { name: "민준", description: "" }, outputLevel: level.value, adultLevel: null });
      assert.ok(system.includes(`- 본문(상태 태그 제외)은 공백 포함 ${RANGES[level.value]}로 쓴다.`), level.label);
      assert.doesNotMatch(system, /\d+\s*(?:~\s*\d+\s*)?문단/, level.label);
    }
  });

  it("유저노트·메시지가 길게 쓰라고 해도 단계 범위가 그보다 뒤에 온다 ('짧게'·'보통'은 길게 나와도 기본만 받는다)", () => {
    // 2026-10-27 실측: '보통'에 유저노트·매 메시지로 4,000자 이상을 요구해도 Flash 평균 1,620자·Sonnet 1,682자로 단계를 따랐다.
    // "다른 분량 요구보다 이 범위가 먼저"라는 문장을 시스템·리마인더에 더해 봐도 줄지 않았고(시스템 문장은 Sonnet 평균 1,930자로 늘었다) 넣지 않았다.
    const userNote = "모든 답변은 반드시 4,000자 이상으로 아주 길게 써 줘.";
    const ask = "*손을 잡는다* (OOC: 이번 답변은 4,000자 이상으로 아주 길게 써 줘)";
    for (const level of OUTPUT_LEVELS) {
      const system = buildSystemPrompt({ character, persona: { name: "민준", description: "" }, userNote, outputLevel: level.value, adultLevel: null });
      assert.ok(system.includes(`# 유저노트 (반드시 반영)\n${userNote}`), level.label);
      assert.ok(system.indexOf(`공백 포함 ${RANGES[level.value]}로 쓴다.`) > system.indexOf(userNote), `${level.label}: 시스템 프롬프트`);
      const [turn] = withFormatReminder([{ role: "user", content: ask }], character.images, { outputLevel: level.value });
      assert.ok(turn.content.indexOf(`본문은 공백 포함 ${RANGES[level.value]}`) > turn.content.indexOf(ask), `${level.label}: 매 턴 리마인더`);
    }
  });

  it("길이 단계를 넘기지 않으면(추천 답장 같은 보조 작업) 분량을 지시하지 않는다", () => {
    const system = buildSystemPrompt({ character, persona: { name: "민준", description: "" }, adultLevel: null });
    assert.ok(!system.includes("공백 포함"), system);
  });

  it("단계를 넘기면 매 턴 형식 리마인더에도 목표 글자 수 범위를 붙인다", () => {
    for (const level of OUTPUT_LEVELS) {
      const [turn] = withFormatReminder([{ role: "user", content: "안녕" }], character.images, { outputLevel: level.value });
      assert.ok(turn.content.endsWith(`, 본문은 공백 포함 ${RANGES[level.value]})`), turn.content);
    }
  });

  it("화면에 보이는 설명도 같은 글자 수다", () => {
    for (const level of OUTPUT_LEVELS) assert.ok(level.hint.includes(level.chars.toLocaleString("ko-KR")), level.label);
  });
});
