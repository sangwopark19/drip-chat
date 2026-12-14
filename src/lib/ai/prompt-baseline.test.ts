import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { it } from "node:test";
import type { KeywordBook, StartingScenario } from "@/db/schema";
import {
  buildSystemPrompt,
  buildTurnContext,
  withFormatReminder,
  type PromptCharacter,
  type PromptInput,
  type PromptTurn,
} from "@/lib/ai/prompt";

/*
 * 기준 프롬프트 스냅숏. 새 선택 기능(세계관 연결 등)을 쓰지 않는 작품의 모델 입력은 글자 하나도 바뀌면 안 된다.
 * 바뀌면 진행 중인 모든 대화의 프롬프트 캐시가 깨지고(prompt.ts 맨 위 설명), 실측으로 다듬은 지시문이 달라진다.
 * prompt-baseline.snapshot.json은 2026-12-04 main(77b513d)의 출력이다.
 * 기준 문구를 일부러 바꿨을 때만 다시 만든다: UPDATE_PROMPT_BASELINE=1 pnpm test
 */

const SNAPSHOT = new URL("./prompt-baseline.snapshot.json", import.meta.url);

const LORE: KeywordBook[] = [
  { id: "k1", title: "열람실", keywords: ["도서관", "열람실"], content: "도서관 3층 열람실은 밤 10시에 문을 닫는다." },
  { id: "k2", keywords: ["우산"], content: "{{char}}는 늘 검은 장우산을 들고 다닌다." },
  { id: "k3", title: "빈 항목", keywords: ["빈칸"], content: "  " },
  { id: "k4", title: "카페", keywords: ["카페", "라떼"], content: "{{user}}와 {{char}}가 처음 만난 곳은 학교 앞 카페다." },
];

const character: PromptCharacter = {
  name: "서하",
  description: "{{user}}의 오랜 친구",
  systemPrompt: "{{char}}는 조용하지만 다정하다.\n\n말투: 반말, 짧게 끊어 말한다.",
  systemTemplate: "default",
  details: {},
  images: [
    { id: "1", url: "/a.webp", emotion: "표지", code: "main" },
    { id: "2", url: "/b.webp", emotion: "미소", code: "smile" },
    { id: "3", url: "/c.webp", emotion: "당황", hidden: true, code: "secret" },
  ],
  keywordBooks: LORE,
};

const scenario: StartingScenario = {
  id: "s1",
  title: "기본 설정",
  situation: "비 오는 오후, {{user}}가 카페 문을 연다.",
  firstMessage: '"왔어?"',
  date: "3월 2일",
  location: "카페",
  playGuide: "",
  replySuggestions: [],
};

const persona = { name: "민준", description: "대학생. {{char}}와 같은 과.", gender: "male" };

const systemCases: Record<string, PromptInput> = {
  "기본 템플릿 · 전체 이용가": {
    character,
    scenario,
    persona,
    userNote: "존댓말을 쓴다.",
    replyChars: 1500,
    adultLevel: null,
    memoryBook: "- 둘은 같은 대학에 다닌다.",
  },
  "기본 템플릿 · 최소 입력": { character: { ...character, systemPrompt: "", description: "", images: [] }, adultLevel: null },
  "이전 상세 정보": {
    character: { ...character, details: { gender: "남성", age: "27", personality: "차분함", jobs: ["사서"], info: "프로필 전용" } },
    persona: { name: "지우", description: "", gender: "female" },
    replyChars: 500,
    adultLevel: null,
  },
  "1:1 롤플레잉 · 일반 수위 · 소설 모드": {
    character: { ...character, systemTemplate: "roleplay" },
    scenario,
    persona,
    replyChars: 2000,
    adultLevel: "standard",
    storyMode: true,
    language: "en",
  },
  "1:1 롤플레잉 · 사진": {
    character: { ...character, systemTemplate: "roleplay", systemPrompt: "{{char}}는 조용하다. 답변은 최대 300자, 3문장 이내로 쓴다." },
    scenario: { ...scenario, situation: "", date: "", location: "" },
    persona,
    replyChars: 1500,
    adultLevel: null,
    photos: true,
  },
  "시뮬레이션 · 노골적 수위 · 본문 장면 이미지": {
    character: { ...character, systemTemplate: "simulation" },
    scenario,
    persona,
    userNote: "{{user}}는 왼손잡이다.",
    replyChars: 3000,
    adultLevel: "explicit",
    photos: true,
    inlineImages: true,
    impersonation: true,
    memoryBook: "- 셋은 폐교에 갇혔다.",
  },
  "커스텀": {
    character: { ...character, systemTemplate: "custom", systemPrompt: "{{char}}의 이야기를 『』 대사로 진행한다." },
    scenario,
    persona,
    userNote: "천천히 전개한다.",
    replyChars: 1500,
    adultLevel: "standard",
    photos: true,
  },
  "프롬프트 확장": {
    character: { ...character, systemTemplate: "custom_plus", systemPrompt: "상태창을 매 답변 끝에 붙인다." },
    persona: { name: "", description: "" },
    replyChars: 1000,
    adultLevel: null,
    language: "ja",
  },
};

const names = { user: "민준", char: "서하" };
const history: PromptTurn[] = [
  { role: "assistant", content: "*우산을 접으며* \"도서관 갈래?\"" },
  { role: "user", content: "좋아. 카페 들렀다 가자." },
];

const turnCases: Record<string, Parameters<typeof buildTurnContext>[0]> = {
  "로어북을 최근 대화에서 고른다": { keywordBooks: LORE, names, history },
  "로어북 적용 개수 1개": { keywordBooks: LORE, names, history, lorebookLimit: 1 },
  "고른 항목·기억·특별 지시·성별": {
    keywordBooks: LORE,
    names,
    history,
    appliedLore: [LORE[3], LORE[0]],
    memories: ["둘은 지난주에 바다에 다녀왔다.", " 민준은 커피를 못 마신다. "],
    turnInstruction: "{{char}}의 시점으로 짧게 쓴다.",
    userGender: "male",
  },
  "문맥 없음": { keywordBooks: [], names: { user: " ", char: "서하" }, history: [{ role: "user", content: "안녕" }] },
};

const turns: PromptTurn[] = [
  { role: "user", content: "(대화를 시작합니다)" },
  { role: "assistant", content: '<status date="3월 2일" location="카페" emotion="미소"/>\n"왔어?"' },
  { role: "user", content: "응, 비가 많이 오네." },
];
const context = buildTurnContext(turnCases["고른 항목·기억·특별 지시·성별"]);

const reminderCases: Record<string, Parameters<typeof withFormatReminder>> = {
  "사용자 메시지 끝": [turns, character.images, { context, placement: "user", replyChars: 1500, characterPrompt: character.systemPrompt }],
  "system 메시지": [turns, character.images, { context, placement: "system", replyChars: 1500, photos: true }],
  "문맥 없이 형식만": [turns, [], {}],
  "본문 장면 이미지 · 작품 상한": [
    turns,
    character.images,
    { inlineImages: true, photos: true, replyChars: 1500, characterPrompt: "답변은 최대 300자, 3문장 이내로 쓴다." },
  ],
  "사용자 턴 없음": [[{ role: "assistant", content: "첫 장면" }], character.images, { context }],
};

function baseline() {
  const map = <T, R>(cases: Record<string, T>, run: (input: T) => R) => Object.fromEntries(Object.entries(cases).map(([k, v]) => [k, run(v)]));
  return {
    buildSystemPrompt: map(systemCases, buildSystemPrompt),
    buildTurnContext: map(turnCases, buildTurnContext),
    withFormatReminder: map(reminderCases, (args) => withFormatReminder(...args)),
  };
}

it("세계관을 연결하지 않은 작품의 프롬프트는 기준 스냅숏과 글자 그대로 같다", () => {
  const current = baseline();
  if (process.env.UPDATE_PROMPT_BASELINE === "1") writeFileSync(SNAPSHOT, `${JSON.stringify(current, null, 2)}\n`);
  const expected = JSON.parse(readFileSync(SNAPSHOT, "utf8")) as ReturnType<typeof baseline>;
  for (const [fn, cases] of Object.entries(current)) {
    const saved = (expected as Record<string, Record<string, unknown>>)[fn] ?? {};
    assert.deepEqual(Object.keys(saved), Object.keys(cases), `${fn}: 스냅숏의 경우 목록이 달라요`);
    for (const [name, value] of Object.entries(cases)) assert.deepEqual(value, saved[name], `${fn} · ${name}`);
  }
});
