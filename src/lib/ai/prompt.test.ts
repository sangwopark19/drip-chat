import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { StartingScenario } from "@/db/schema";
import {
  buildSystemPrompt,
  buildTurnContext,
  contextPlacement,
  developerTurnContext,
  scenarioOpening,
  withFormatReminder,
  type ContextPlacement,
  type ModelTurn,
  type PromptCharacter,
  type PromptTurn,
} from "@/lib/ai/prompt";
import { contextWindow } from "@/lib/chat/context-window";

const LORE = "도서관 3층 열람실은 밤 10시에 문을 닫는다.";

const character: PromptCharacter = {
  name: "서하",
  description: "{{user}}의 오랜 친구",
  systemPrompt: "{{char}}는 조용하지만 다정하다.",
  details: { personality: "차분함" },
  images: [
    { id: "1", url: "/a.webp", emotion: "기본" },
    { id: "2", url: "/b.webp", emotion: "미소" },
  ],
  keywordBooks: [{ id: "k1", keywords: ["도서관"], content: LORE }],
};
const scenario: StartingScenario = {
  id: "s1",
  title: "",
  situation: "비 오는 오후.",
  firstMessage: '"왔어?"',
  date: "3월 2일",
  location: "카페",
  playGuide: "",
  replySuggestions: [],
};
const names = { user: "민준", char: "서하" };

/** 방의 i번째 메시지 (짝수는 사용자, 홀수는 캐릭터). 가끔 로어북 키워드가 나온다. */
const messageAt = (i: number): PromptTurn => ({
  role: i % 2 === 0 ? "user" : "assistant",
  content: i % 6 === 0 ? `도서관에 가자 (${i})` : `메시지 ${i}`,
});

const memoryBook = "- 둘은 같은 대학에 다닌다.";

/** buildChatContext와 같은 순서로, 기록 total개(마지막은 방금 보낸 사용자 메시지)인 방의 모델 입력을 만든다. */
function requestAt(total: number, limit: number, placement: ContextPlacement = "user") {
  const recent = Array.from({ length: Math.min(total, limit + 2) }, (_, k) => messageAt(total - Math.min(total, limit + 2) + k));
  const { start, messages } = contextWindow(recent, total, limit);
  const turns: PromptTurn[] = messages.map((m) => ({ ...m }));
  if (start === 0) turns.unshift({ role: "assistant", content: scenarioOpening(scenario, names, character.images) });
  const system = buildSystemPrompt({ character, scenario, persona: { name: names.user, description: "" }, outputLevel: 2, allowAdult: false, memoryBook });
  const context = buildTurnContext({
    keywordBooks: character.keywordBooks,
    names,
    history: turns,
    memories: [`${total}번째 즈음 떠올린 기억`],
    turnInstruction: total % 4 === 1 ? "이번에는 짧게 답한다." : undefined,
  });
  if (turns[0]?.role === "assistant") turns.unshift({ role: "user", content: "(대화를 시작합니다)" });
  return { start, system, messages: withFormatReminder(turns, character.images, { context, placement }) };
}

/** Venice가 Claude 요청에서 캐시하는 대화 앞부분: 끝에서 두 번째 사용자 메시지까지 */
function cachedPrefix(messages: ModelTurn[]) {
  const users = messages.flatMap((m, i) => (m.role === "user" ? [i] : []));
  return users.length >= 2 ? messages.slice(0, users[users.length - 2] + 1) : [];
}

/** OpenAI(GPT-5.6 이후) 자동 저장 지점: 가장 최근 사용자 메시지 끝까지. 다음 요청은 앞선 사용자 메시지 끝에서 이 저장본을 찾는다. */
function implicitPrefix(messages: ModelTurn[]) {
  return messages.slice(0, messages.findLastIndex((m) => m.role === "user") + 1);
}

describe("프롬프트 캐시 배치", () => {
  it("턴마다 바뀌는 섹션은 시스템 프롬프트가 아니라 마지막 사용자 턴에 붙는다", () => {
    const { system, messages } = requestAt(61, 40);
    assert.ok(!system.includes(LORE));
    for (const heading of ["# 관련 설정", "# 떠올린 기억", "# 이번 답변 특별 지시"]) assert.ok(!system.includes(heading), heading);
    assert.ok(system.trimEnd().endsWith("- 둘은 같은 대학에 다닌다."), "메모리북은 시스템 프롬프트 맨 끝");
    const last = messages[messages.length - 1];
    assert.equal(last.role, "user");
    assert.match(last.content, /^도서관에 가자 \(60\)\n\n<context>\n# 관련 설정 \(로어북\)\n- 도서관/);
    assert.ok(last.content.includes("61번째 즈음 떠올린 기억"));
    assert.ok(last.content.includes("# 이번 답변 특별 지시"));
    assert.ok(last.content.endsWith(")") && last.content.includes("</context>\n\n(형식: "));
    // 나머지 메시지는 원문 그대로다.
    for (const m of messages.slice(0, -1)) assert.ok(!m.content.includes("<context>") && !m.content.includes("(형식:"));
  });

  it("문맥이 없으면 형식 리마인더만 붙는다", () => {
    const [turn] = withFormatReminder([{ role: "user", content: "안녕" }], character.images, { context: "" });
    assert.equal(turn.content, '안녕\n\n(형식: 답변 첫 줄에 <status date="…" location="…" emotion="…"/> 태그를 먼저 쓰고 둘째 줄부터 본문, emotion은 기본·미소 중 하나를 그대로)');
  });

  for (const limit of [20, 40, 80]) {
    it(`기억 범위 ${limit}: 같은 블록의 연속 턴은 시스템 프롬프트와 이전 턴의 캐시 구간이 그대로다`, () => {
      let boundaries = 0;
      let hits = 0;
      for (let total = 1; total + 2 <= 301; total += 2) {
        const a = requestAt(total, limit);
        const b = requestAt(total + 2, limit);
        assert.equal(b.system, a.system);
        if (a.start !== b.start) {
          boundaries++;
          assert.notDeepEqual(b.messages[0], a.messages[0]);
          continue;
        }
        const prefix = cachedPrefix(a.messages);
        assert.deepEqual(b.messages.slice(0, prefix.length), prefix, `total ${total}`);
        if (prefix.length) hits++;
      }
      // 블록 경계(기억 범위 + 1, 이후 블록 크기마다)에서만 앞부분이 바뀌고, 나머지 턴은 모두 이전 턴의 캐시를 읽는다.
      const step = Math.min(20, limit / 2);
      assert.equal(boundaries, Math.floor((300 - limit) / step) + 1);
      assert.equal(hits, 150 - boundaries);
    });
  }

  it("같은 방이면 매 요청 같은 입력이 나온다", () => {
    assert.deepEqual(requestAt(97, 40), requestAt(97, 40));
  });

  it("OpenAI GPT 모델만 턴 문맥을 마지막 사용자 턴 뒤 system 메시지로 보낸다", () => {
    for (const id of ["openai-gpt-6-sol", "openai-gpt-6-luna", "openai-gpt-61-sol"]) assert.equal(contextPlacement(id), "system", id);
    for (const id of ["claude-haiku-5-5", "gemini-3-8-flash", "kimi-k2-6", "z-ai-glm-5-3-flash", "openai-gpt-oss-120b"]) {
      assert.equal(contextPlacement(id), "user", id);
    }
  });

  it("system 배치: 마지막 사용자 메시지는 원문 그대로이고 바로 뒤 system 메시지에 같은 문맥과 리마인더가 들어간다", () => {
    const user = requestAt(61, 40);
    const { system, messages } = requestAt(61, 40, "system");
    assert.equal(system, user.system);
    const [last, tail] = messages.slice(-2);
    assert.deepEqual(last, { role: "user", content: "도서관에 가자 (60)" });
    assert.equal(tail.role, "system");
    assert.equal(`${last.content}\n\n${tail.content}`, user.messages.at(-1)?.content);
    assert.deepEqual(messages.slice(0, -2), user.messages.slice(0, -1));
  });

  it("Venice 요청에서는 대화 뒤쪽 턴 문맥만 developer 역할로 바꾼다 (OpenAI 모델만)", () => {
    const { system, messages } = requestAt(61, 40, "system");
    const sent = [{ role: "system", content: system }, ...messages];
    const body = developerTurnContext({ model: "openai-gpt-6-sol", messages: sent, max_tokens: 16 });
    assert.deepEqual(body, {
      model: "openai-gpt-6-sol",
      messages: [...sent.slice(0, -1), { ...sent.at(-1), role: "developer" }],
      max_tokens: 16,
    });
    const other = { model: "claude-haiku-5-5", messages: sent };
    assert.equal(developerTurnContext(other), other);
  });

  for (const limit of [20, 40, 80]) {
    it(`기억 범위 ${limit}, system 배치: 같은 블록의 연속 턴은 이전 턴의 마지막 사용자 메시지까지 그대로다 (OpenAI 자동 저장 지점)`, () => {
      let hits = 0;
      for (let total = 1; total + 2 <= 301; total += 2) {
        const a = requestAt(total, limit, "system");
        const b = requestAt(total + 2, limit, "system");
        if (a.start !== b.start) continue;
        const prefix = implicitPrefix(a.messages);
        assert.deepEqual(b.messages.slice(0, prefix.length), prefix, `total ${total}`);
        // user 배치면 그 메시지 끝의 문맥이 다음 턴에 빠져 저장본이 맞지 않는다 (2026-10 GPT-6 Sol 실측에서 시스템 프롬프트만 읽힌 원인).
        const before = implicitPrefix(requestAt(total, limit).messages);
        assert.notDeepEqual(requestAt(total + 2, limit).messages.slice(0, before.length), before, `total ${total}`);
        hits++;
      }
      const step = Math.min(20, limit / 2);
      assert.equal(hits, 150 - (Math.floor((300 - limit) / step) + 1));
    });
  }
});
