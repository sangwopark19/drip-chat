import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { StatusWindowConfig } from "@/db/schema";
import { replyMaxTokens, tokensPerChar } from "@/lib/ai/reply-budget";
import { statusWindowReserveTokens, usageWithoutStatusWindow } from "@/lib/ai/status-window-budget";
import { bodyChars } from "@/lib/chat-format";
import { replyExtraCharge, replyTokens } from "@/lib/chat/pricing";
import { STATUS_WINDOW_LIMITS, statusWindowChars } from "@/lib/status-window";

/*
 * 고정 상태창 태그의 출력 토큰 몫: 출력 상한은 더 열어 두고, 답변 뒤 차감에서는 뺀다(이용자에게 더 받지 않는다). 실행: pnpm test
 */

const config: StatusWindowConfig = {
  enabled: true,
  fields: [
    { id: "day", label: "날짜" },
    { id: "time", label: "시간" },
    { id: "love", label: "호감도" },
  ],
};
const CLAUDE = "claude-sonnet-5";
const GEMINI = "gemini-3-8-flash";
const TAG = '<hud 날짜="10월 14일 수요일" 시간="18:30" 호감도="35"/>';
const body = `<status date="10월 14일 저녁" location="옥상" emotion="기본"/>\n${'*난간에 기대어 선다.* "왔네?"\n'.repeat(120)}`.trimEnd();
const withTag = `${body}\n${TAG}`;

describe("출력 상한 여유", () => {
  it("상태창이 없거나 꺼져 있으면 0이라 출력 상한이 그대로다", () => {
    for (const off of [undefined, null, { ...config, enabled: false }, { enabled: true, fields: [] }]) {
      assert.equal(statusWindowReserveTokens(CLAUDE, off), 0);
    }
    const base = { model: { id: CLAUDE }, multiplier: 1, thinking: "none" as const };
    assert.equal(replyMaxTokens({ ...base, reserve: 0 }), replyMaxTokens(base));
    assert.equal(replyMaxTokens({ ...base, reserve: statusWindowReserveTokens(CLAUDE, undefined) }), replyMaxTokens(base));
  });

  it("켜져 있으면 값 300자와 태그 글자를 모델 계열의 글자당 토큰으로 바꾼 만큼 더 연다", () => {
    const claude = statusWindowReserveTokens(CLAUDE, config);
    const gemini = statusWindowReserveTokens(GEMINI, config);
    assert.equal(claude >= Math.ceil(STATUS_WINDOW_LIMITS.values * tokensPerChar(CLAUDE)), true);
    assert.equal(claude < 500, true);
    assert.equal(gemini < claude, true);
    const base = { model: { id: CLAUDE }, multiplier: 2, thinking: "none" as const };
    assert.equal(replyMaxTokens({ ...base, reserve: claude }), replyMaxTokens(base) + claude);
  });

  it("모델의 최대 출력은 넘지 않는다", () => {
    const base = { model: { id: CLAUDE, maxOutputTokens: 2000 }, multiplier: 4, thinking: "none" as const };
    assert.equal(replyMaxTokens({ ...base, reserve: 400 }), 2000);
  });
});

describe("답변 뒤 차감에서 상태창 태그 몫 빼기", () => {
  const tagTokens = Math.ceil(statusWindowChars(withTag) * tokensPerChar(CLAUDE));

  it("태그가 없는 답변과 사용량이 없는 답변은 그대로 둔다", () => {
    const usage = { outputTokens: 1800, reasoningTokens: 0 };
    assert.equal(usageWithoutStatusWindow(usage, body, CLAUDE), usage);
    assert.equal(usageWithoutStatusWindow(undefined, withTag, CLAUDE), undefined);
  });

  it("태그 글자 수만큼 출력 토큰을 줄이고 추론 토큰은 건드리지 않는다", () => {
    assert.equal(statusWindowChars(withTag), TAG.length);
    assert.deepEqual(usageWithoutStatusWindow({ outputTokens: 1800, reasoningTokens: 300 }, withTag, CLAUDE), {
      outputTokens: 1800 - tagTokens,
      reasoningTokens: 300,
    });
  });

  it("보이는 출력(출력 − 추론)이 0 아래로 내려가지 않는다", () => {
    assert.deepEqual(usageWithoutStatusWindow({ outputTokens: 310, reasoningTokens: 300 }, withTag, CLAUDE), { outputTokens: 300, reasoningTokens: 300 });
    assert.deepEqual(usageWithoutStatusWindow({ outputTokens: 100, reasoningTokens: 300 }, withTag, CLAUDE), { outputTokens: 100, reasoningTokens: 300 });
  });

  it("태그를 쓴 답변의 차감은 태그 없는 같은 답변과 같다 (본문 글자 수·추가 차감)", () => {
    assert.equal(bodyChars(withTag), bodyChars(body));
    const model = { id: CLAUDE, cost: 100, supportsReasoning: false };
    for (const visible of [1400, 1590, 1600, 1890, 2400]) {
      const plain = replyTokens(CLAUDE, bodyChars(body), { outputTokens: visible, reasoningTokens: 0 });
      const tagged = replyTokens(
        CLAUDE,
        bodyChars(withTag),
        usageWithoutStatusWindow({ outputTokens: visible + tagTokens, reasoningTokens: 0 }, withTag, CLAUDE),
      );
      assert.deepEqual(tagged, plain, `보이는 출력 ${visible}토큰`);
      const charge = (tokens: typeof plain) => replyExtraCharge({ model, multiplier: 2, thinking: "low", ...tokens }).drips;
      assert.equal(charge(tagged), charge(plain));
    }
  });
});
