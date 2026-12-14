import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { StatusWindowConfig } from "@/db/schema";
import { replyMaxTokens, tokensPerChar } from "@/lib/ai/reply-budget";
import { statusWindowReserveTokens, usageWithoutStatusWindow } from "@/lib/ai/status-window-budget";
import { bodyChars, parseAssistantText } from "@/lib/chat-format";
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
const STATUS_LINE = '<status date="10월 14일 저녁" location="옥상" emotion="기본"/>';
const body = `${STATUS_LINE}\n${'*난간에 기대어 선다.* "왔네?"\n'.repeat(120)}`.trimEnd();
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
    assert.equal(usageWithoutStatusWindow(usage, body, CLAUDE, config), usage);
    assert.equal(usageWithoutStatusWindow(undefined, withTag, CLAUDE, config), undefined);
  });

  it("태그 글자 수만큼 출력 토큰을 줄이고 추론 토큰은 건드리지 않는다", () => {
    assert.equal(statusWindowChars(withTag), TAG.length);
    assert.deepEqual(usageWithoutStatusWindow({ outputTokens: 1800, reasoningTokens: 300 }, withTag, CLAUDE, config), {
      outputTokens: 1800 - tagTokens,
      reasoningTokens: 300,
    });
  });

  it("보이는 출력(출력 − 추론)이 0 아래로 내려가지 않는다", () => {
    assert.deepEqual(usageWithoutStatusWindow({ outputTokens: 310, reasoningTokens: 300 }, withTag, CLAUDE, config), { outputTokens: 300, reasoningTokens: 300 });
    assert.deepEqual(usageWithoutStatusWindow({ outputTokens: 100, reasoningTokens: 300 }, withTag, CLAUDE, config), { outputTokens: 100, reasoningTokens: 300 });
  });

  it("태그를 쓴 답변의 차감은 태그 없는 같은 답변과 같다 (본문 글자 수·추가 차감)", () => {
    assert.equal(bodyChars(withTag, undefined, true), bodyChars(body, undefined, true));
    const model = { id: CLAUDE, cost: 100, supportsReasoning: false };
    for (const visible of [1400, 1590, 1600, 1890, 2400]) {
      const plain = replyTokens(CLAUDE, bodyChars(body, undefined, true), { outputTokens: visible, reasoningTokens: 0 });
      const tagged = replyTokens(
        CLAUDE,
        bodyChars(withTag, undefined, true),
        usageWithoutStatusWindow({ outputTokens: visible + tagTokens, reasoningTokens: 0 }, withTag, CLAUDE, config),
      );
      assert.deepEqual(tagged, plain, `보이는 출력 ${visible}토큰`);
      const charge = (tokens: typeof plain) => replyExtraCharge({ model, multiplier: 2, thinking: "low", ...tokens }).drips;
      assert.equal(charge(tagged), charge(plain));
    }
  });
});

describe("상태창을 켠 작품에서만, 다 쓴 태그만, 열어 둔 몫까지만 뺀다", () => {
  const gemini = { outputTokens: 5000, reasoningTokens: 0 };

  it("상태창이 없는 작품은 같은 모양의 글을 본문에 남기고 차감에서도 빼지 않는다", () => {
    const creatorHud = `${body}\n<HUD HP=30 MP=20>`;
    assert.ok(parseAssistantText(creatorHud).body.endsWith("<HUD HP=30 MP=20>"));
    assert.ok(parseAssistantText(withTag).body.endsWith(TAG));
    assert.equal(bodyChars(creatorHud), bodyChars(body) + "\n<HUD HP=30 MP=20>".length);
    for (const off of [undefined, null, { ...config, enabled: false }]) {
      assert.equal(usageWithoutStatusWindow(gemini, withTag, GEMINI, off), gemini);
    }
  });

  it("형식이 깨진 태그 줄은 화면에서는 가려도 본문 글자로 세고 출력 토큰에서 빼지 않는다", () => {
    const paragraph = (n: number) => `<hud ${"가나다라마 바사아자차 ".repeat(n)}`;
    const broken = `${STATUS_LINE}\n${paragraph(170)}\n\n${paragraph(170)}`;
    assert.equal(parseAssistantText(broken, { statusWindow: true }).body, "");
    assert.ok(bodyChars(broken, undefined, true) > 4000);
    assert.equal(bodyChars(broken, undefined, true), bodyChars(broken));
    assert.equal(statusWindowChars(broken), 0);
    assert.equal(usageWithoutStatusWindow(gemini, broken, GEMINI, config), gemini);
  });

  it("다 쓴 태그가 아무리 길어도 출력 상한에 더 열어 둔 토큰까지만 뺀다", () => {
    const huge = `${body}\n<hud 날짜="${"가".repeat(5000)}"/>`;
    const reserve = statusWindowReserveTokens(GEMINI, config);
    assert.ok(Math.ceil(statusWindowChars(huge) * tokensPerChar(GEMINI)) > reserve);
    assert.deepEqual(usageWithoutStatusWindow(gemini, huge, GEMINI, config), { outputTokens: 5000 - reserve, reasoningTokens: 0 });
  });
});
