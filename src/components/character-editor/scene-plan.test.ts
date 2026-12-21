import assert from "node:assert/strict";
import { test } from "node:test";
import { registerHooks } from "node:module";
import { pathToFileURL } from "node:url";
import { buildSystemPrompt, selectLorebook } from "@/lib/ai/prompt";
import { PREVIEW_CHAT_LIMIT } from "@/lib/config";
import { emptyDraft, emptyScenario } from "@/lib/validation/character";
import { previewSetup } from "@/app/api/characters/preview/preview-draft";
import { followUpProblem, inspectReply, previewPersona, previewTarget, shortPreview } from "./scene-plan";

function example() {
  const scenario = {
    ...emptyScenario("환승"),
    situation: "개찰구에서 비를 피하던 둘.",
    firstMessage: "같이 갈래요?",
    replySuggestions: ["시간표부터 보자.", "싫어. 혼자 갈게."],
    recommendedPersonas: [{ name: "하늘", description: "처음 도착한 여행자" }],
  };
  return {
    ...emptyDraft(), scenarios: [scenario], name: "가람", description: "기차역에서 만난 동행",
    systemPrompt: "호칭과 거절을 존중한다.",
    images: [{ id: "img0", url: "/files/a.png", emotion: "표지", code: "cover" }],
  };
}

test("선택지에만 나오는 낱말을 기존 로어북에 연결하며, 거절에 다른 분기를 적용하지 않는다", () => {
  const draft = example();
  const scenario = draft.scenarios[0];
  const term = "시간표";
  const content = "시간표를 물으면 막차 시각을 알려 준다.";
  assert.equal(followUpProblem(draft, scenario, 0, term, content), null);
  assert.ok(followUpProblem(draft, scenario, 0, "없는 말", content));
  assert.ok(followUpProblem(draft, scenario, 0, term, " "));
  draft.keywordBooks.push({ id: "k", title: "막차", keywords: [term], content });
  assert.ok(followUpProblem(draft, scenario, 0, term, content));
  assert.equal(selectLorebook(draft.keywordBooks, [{ role: "user", content: scenario.replySuggestions[0] }]).applied[0].content, content);
  assert.deepEqual(selectLorebook(draft.keywordBooks, [{ role: "user", content: scenario.replySuggestions[1] }]).applied, []);
  draft.keywordBooks = [];
  scenario.firstMessage = "혹시 시간표 있어요?";
  assert.ok(followUpProblem(draft, scenario, 0, term, content));
});

test("빈 시작 설정과 빈 추천 역할을 건너뛰어도 같은 장면, 같은 역할로 보낸다", () => {
  const draft = example();
  const scene = draft.scenarios[0];
  const input = { ...draft, scenarios: [emptyScenario("기본"), emptyScenario(), scene] };
  scene.recommendedPersonas.unshift({ name: " ", description: "" });
  const target = previewTarget(input, 2, { shortMode: true, personaIndex: 1 });
  assert.deepEqual(target, { scenarioIndex: 1, options: { shortMode: true, personaIndex: 0 } });
});

test("5회·6회 경계, 호칭과 약속은 짧은 분량·일반 분량·다음 방문 문맥에 보존한다", () => {
  const draft = example();
  const scene = draft.scenarios[0];
  const persona = previewPersona(scene, 0)!;
  const { character, scenario } = previewSetup(draft, 0, { char: draft.name, user: persona.name });
  assert.equal(previewPersona(scene, 1), null);
  for (const turn of [1, 5, 6, 15]) {
    const shortReply = shortPreview(true, turn, false);
    assert.equal(shortReply, turn <= 5);
    assert.equal(shortPreview(false, turn, false), false);
    assert.equal(shortPreview(true, turn, true), false);
    const prompt = buildSystemPrompt({
      character, scenario, persona, shortReply, replyChars: shortReply ? 250 : 1200, adultLevel: null,
      memoryBook: turn === 15 ? "하늘은 동행을 거절하고 다음날 승강장에서 만나기로 했다." : undefined,
    });
    assert.match(prompt, /하늘/);
    assert.match(prompt, /처음 도착한 여행자/);
    assert.match(prompt, /호칭과 거절/);
    if (turn === 15) assert.match(prompt, /동행을 거절하고 다음날 승강장/);
  }
  assert.deepEqual(inspectReply(" 오늘, 하늘 ", "하늘"), { length: 6, found: true });
  assert.equal(inspectReply("아니", "네").found, false);
  assert.equal(inspectReply("나중에", " ").found, null);
});

// 인증과 DB 의존성만 격리한다. 모델은 키를 지운 프로젝트 모의 모델, 응답은 실제 AI SDK 스트림이다.
export async function getCurrentUser() { return { id: "maker" }; }
export async function adultContentLevelFor() { return null; }
export async function rateLimit() { return true; }
export async function loadPreviewWorld() { return null; }
export async function findUtilityChatModel() { return { id: "mock" }; }
export function webAiGuard() { return undefined; }
export async function recordUsage() {}
export function textUsage() { return {}; }
export function failureNote() { return ""; }

test("편집기에서만 5번째까지 짧게, 6번째 일반 분량이 이어지고 기존 테스트 한도는 유지한다", async () => {
  delete process.env.VENICE_API_KEY;
  process.env.MOCK_CHUNK_DELAY_MS = "1";
  const hooks = registerHooks({
    resolve(id, context, next) {
      if (["@/lib/session", "@/lib/rate-limit", "@/lib/ai/models", "@/lib/ai/usage", "@/lib/mobile/web-ai", "@/lib/worlds/linked"].includes(id)) {
        return { shortCircuit: true, url: pathToFileURL(__filename).href };
      }
      return next(id, context);
    },
  });
  const { POST } = await import("@/app/api/characters/preview/route").finally(() => hooks.deregister());
  function send(turn: number) {
    const messages = Array.from({ length: turn * 2 - 1 }, (_, i) => ({
      role: i % 2 === 0 ? "user" : "assistant", parts: [{ type: "text", text: i % 2 === 0 ? "혼자 갈게요." : "네." }],
    }));
    const body = JSON.stringify({ messages, draft: example(), scenarioIndex: 0, options: { shortMode: true, personaIndex: 0 } });
    return POST(new Request("https://example.invalid/api/characters/preview", { method: "POST", body }));
  }
  for (const turn of [5, 6]) {
    const response = await send(turn);
    const text = await response.text();
    assert.equal(response.status, 200, text);
    assert.match(text, turn === 5 ? /"short":true/ : /"short":false/);
    assert.match(text, /"firstMs":\d+/);
    assert.match(text, /"endMs":\d+/);
  }
  assert.equal((await send(PREVIEW_CHAT_LIMIT + 1)).status, 400);
});
