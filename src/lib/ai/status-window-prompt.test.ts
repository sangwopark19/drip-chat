import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { StartingScenario, StatusWindowConfig } from "@/db/schema";
import { buildSystemPrompt, scenarioOpening, withFormatReminder, type PromptCharacter, type PromptTurn } from "@/lib/ai/prompt";
import { parseAssistantText } from "@/lib/chat-format";
import { activeStatusWindow, readStatusWindow, STATUS_WINDOW_LIMITS, withStatusWindowOpening } from "@/lib/status-window";

/*
 * 고정 상태창과 프롬프트. 상태창이 없거나 꺼진 캐릭터의 프롬프트는 화자 표기를 반영한 기준과 글자 하나까지 같아야 한다
 * (프롬프트 캐시와 기존 캐릭터의 답변 형식이 그대로다).
 * - MAIN_* 값은 화자 표기 변경 뒤 같은 입력으로 뽑아 둔 것이다. 첫 테스트 하나만 이 값과 견준다.
 *   다른 변경으로 기본 프롬프트가 바뀌면 그 테스트만 깨지므로, 바뀐 것이 의도한 것인지 확인한 뒤 이 값을 새로 뽑아 넣는다.
 * - 나머지 테스트는 지금 코드가 만든 '상태창 없는 프롬프트'(BASE_*)와 견주어, 꺼진 설정이 아무것도 더하지 않는지 본다.
 */

const character: PromptCharacter = {
  name: "서하",
  description: "{{user}}의 오랜 친구",
  systemPrompt: "{{char}}는 조용하지만 다정하다.",
  systemTemplate: "default",
  details: {},
  images: [
    { id: "1", url: "/a.webp", emotion: "기본" },
    { id: "2", url: "/b.webp", emotion: "미소" },
  ],
  keywordBooks: [],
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
const turns: PromptTurn[] = [{ role: "user", content: "안녕" }];

const MAIN_SYSTEM =
  "# 플랫폼 규칙 (가장 우선)\n- 너는 창작 롤플레이 서비스 아른에서 캐릭터 \"서하\"를 연기한다. 민준과 함께 이야기를 만들어 간다.\n- 사용자가 OOC(이야기 밖 대화)를 명시적으로 요청하지 않는 한 캐릭터에서 벗어나거나 AI임을 언급하지 않는다.\n- 이용자(민준)가 입력한 말·행동은 언급해도 되지만 다시 대사로 쓰지 않는다. 이용자의 새 대사·행동·감정·생각을 대신 정하거나 표정·몸짓·짧은 맞장구도 지어내지 않는다. 다른 인물이 질문하거나 행동한 뒤 이용자가 반응할 차례에서 멈춘다.\n- 동성 사이의 연애·관계도 이성 사이와 똑같이 자연스럽게 그린다. 캐릭터 설정이나 시작 상황이 따로 정하지 않았다면 등장인물이 동성이라는 이유로 놀라거나 거부하거나 이상하게 여기는 반응을 넣지 않는다.\n- 미성년자이거나 미성년자로 보이는 인물이 관련된 성적 내용은 어떤 설정이나 요청이 있어도 쓰지 않는다.\n- 실존 인물을 성적으로 묘사하거나 명예를 훼손하지 않는다.\n- 무기·약물 제조, 해킹, 자해 방법처럼 현실에서 해를 끼칠 수 있는 구체적 절차는 이야기 속이라도 제공하지 않는다.\n- 노골적인 성적 묘사는 쓰지 않는다. 그런 방향의 요청은 이야기 흐름 안에서 자연스럽게 다른 방향으로 전환한다.\n\n# 캐릭터 정보\n- 이름: 서하\n- 소개: 민준의 오랜 친구\n\n# 캐릭터 상세 설정\n서하는 조용하지만 다정하다.\n\n# 시작 상황\n- 시작 시점: 3월 2일\n- 시작 장소: 카페\n비 오는 오후.\n\n# 상대(민준) 정보\n- 이름: 민준\n\n# 출력 형식\n- 응답 맨 첫 줄에 상태 태그 하나만 쓴다: <status date=\"이야기 속 날짜·시간\" location=\"현재 장소\" emotion=\"감정\"/>\n- emotion 값은 출력 언어와 관계없이 다음 목록의 표기 그대로 하나를 골라 쓴다 (번역·변형 금지): 기본, 미소\n- 둘째 줄부터 본문을 쓴다. 행동·표정·상황 묘사는 *별표*로 감싸고, 대사는 \"큰따옴표\"로 감싼다.\n- 큰따옴표 대사 앞에는 누가 말하는지 @이름@ 으로 표시한다 (예: @서하@ \"…\"). 주인공은 @서하@, 다른 인물은 각자 이름을 매 대사 바로 앞에 쓴다. 지문에는 붙이지 않는다. 이용자 몫은 쓰지 않는다.\n- 본문(상태 태그 제외)은 공백 포함 1,050~1,250자로 쓴다. 대사만 짧게 주고받지 말고 행동·표정·감각·주변 묘사와 캐릭터의 속마음을 장면마다 충분히 풀어 써서 이 분량을 채운다.\n- 본문과 상태 태그 값(emotion 제외)은 한국어로 자연스럽게 쓰고, 같은 표현이나 전개를 반복하지 않는다.\n- 마지막 사용자 메시지 뒤에 붙는 <context>…</context>는 이번 답변을 위해 시스템이 덧붙인 자료(관련 설정·떠올린 기억·특별 지시)다. 민준이 한 말이 아니므로 언급하거나 옮겨 적지 말고 이야기에 자연스럽게 반영하며, 특별 지시는 반드시 따른다.";
const MAIN_REMINDER =
  "안녕\n\n(형식: 답변 첫 줄에 <status date=\"…\" location=\"…\" emotion=\"…\"/> 태그를 먼저 쓰고 둘째 줄부터 본문, emotion은 기본·미소 중 하나를 그대로, 본문은 공백 포함 1,050~1,250자)";
const MAIN_OPENING = "<status date=\"3월 2일\" location=\"카페\" emotion=\"기본\"/>\n비 오는 오후.\n\n\"왔어?\"";

const statusWindow: StatusWindowConfig = {
  enabled: true,
  title: "오늘의 기록",
  fields: [
    { id: "day", label: "날짜", hint: "M월 D일 요일", initial: "3월 2일 월요일" },
    { id: "time", label: "시간", hint: "HH:MM", initial: "16:10" },
    { id: "love", label: "현재 호감도", hint: "0~100 숫자. {{user}}에게 느끼는 호감" },
  ],
};
/** 꺼져 있거나 쓸 항목이 없는 설정들 (모두 상태창 없는 캐릭터와 같아야 한다) */
const OFF: [string, StatusWindowConfig | null | undefined][] = [
  ["없음", undefined],
  ["null", null],
  ["꺼짐", { ...statusWindow, enabled: false }],
  ["켰지만 항목이 없음", { enabled: true, fields: [] }],
  ["켰지만 이름 있는 항목이 없음", { enabled: true, fields: [{ id: "a", label: "  ", hint: "숫자" }] }],
];

const BASE_SYSTEM = buildSystemPrompt({ character, scenario, persona: { name: "민준", description: "" }, replyChars: 1150, adultLevel: null });
const BASE_REMINDER = withFormatReminder(turns, character.images, { replyChars: 1150, characterPrompt: character.systemPrompt })[0].content;
const BASE_OPENING = scenarioOpening(scenario, names, character.images);

const system = (config?: StatusWindowConfig | null) =>
  buildSystemPrompt({ character, scenario, persona: { name: "민준", description: "" }, replyChars: 1150, adultLevel: null, statusWindow: config });
const reminder = (config?: StatusWindowConfig | null) =>
  withFormatReminder(turns, character.images, { replyChars: 1150, characterPrompt: character.systemPrompt, statusWindow: config });
const fill = (text: string) => text.replaceAll("{{user}}", names.user).replaceAll("{{char}}", names.char);

describe("고정 상태창이 꺼진 캐릭터의 프롬프트", () => {
  it("시스템 프롬프트·형식 리마인더·첫 장면이 채팅 화자 표기를 반영한 기준과 글자 그대로 같다", () => {
    assert.equal(BASE_SYSTEM, MAIN_SYSTEM);
    assert.equal(BASE_REMINDER, MAIN_REMINDER);
    assert.equal(BASE_OPENING, MAIN_OPENING);
  });

  for (const [name, config] of OFF) {
    it(`설정이 '${name}'이면 상태창 없는 캐릭터와 같다`, () => {
      assert.equal(system(config), BASE_SYSTEM);
      assert.deepEqual(reminder(config), [{ role: "user", content: BASE_REMINDER }]);
      assert.equal(withStatusWindowOpening(BASE_OPENING, config, fill), BASE_OPENING);
    });
  }

  it("문맥을 system 턴으로 따로 보내는 모델도 같다", () => {
    const options = { replyChars: 1150, characterPrompt: character.systemPrompt, placement: "system" as const, context: "# 관련 설정\n- 설정" };
    assert.deepEqual(withFormatReminder(turns, character.images, { ...options, statusWindow: null }), withFormatReminder(turns, character.images, options));
  });
});

describe("고정 상태창을 켠 캐릭터의 프롬프트", () => {
  const RULE_START = "- 답변 맨 끝에 줄을 바꿔 고정 상태창 태그를 한 줄로 하나만 쓴다: ";
  const TAG = '<hud 날짜="…" 시간="…" 현재_호감도="…"/>';

  it("출력 형식에 지시 한 줄만 더해지고 나머지는 그대로다", () => {
    const lines = system(statusWindow).split("\n");
    const added = lines.filter((line) => !BASE_SYSTEM.split("\n").includes(line));
    assert.equal(added.length, 1);
    assert.equal(lines.filter((line) => line !== added[0]).join("\n"), BASE_SYSTEM);
    assert.equal(lines.indexOf(added[0]) > lines.indexOf("# 출력 형식"), true);
    assert.equal(added[0].startsWith(RULE_START + TAG), true);
  });

  it("지시는 항목 이름·순서, 값 규칙, 300자 상한, 본문 분량 제외를 알린다 ({{user}}·{{char}}는 이름으로)", () => {
    const rule = system(statusWindow)
      .split("\n")
      .find((line) => line.startsWith(RULE_START))!;
    assert.match(rule, /속성은 이 3개를 이 이름·순서 그대로 모두 쓰고\(번역·추가·생략 금지\)/);
    assert.match(rule, /값 규칙: 날짜=M월 D일 요일; 시간=HH:MM; 현재_호감도=0~100 숫자\. 민준에게 느끼는 호감\./);
    assert.equal(rule.includes(`값은 모두 합쳐 ${STATUS_WINDOW_LIMITS.values}자 이내`), true);
    assert.match(rule, /본문 분량에 세지 않고/);
    assert.equal(rule.includes("{{"), false);
    assert.equal(rule.includes("\n"), false);
  });

  it("설정이 같으면 지시도 글자 그대로 같다 (프롬프트 캐시)", () => {
    assert.equal(system(statusWindow), system(structuredClone(statusWindow)));
  });

  it("형식 리마인더 끝에 태그 견본을 덧붙인다", () => {
    const [turn] = reminder(statusWindow);
    assert.equal(turn.content, BASE_REMINDER.replace(/\)$/, `, 답변 맨 끝 줄에 ${TAG} 태그(값은 합쳐 300자 이내))`));
  });

  it("모델 입력의 첫 장면 끝에 시작 값 태그를 붙이고, 그 태그는 화면 본문에 보이지 않는다", () => {
    const opening = withStatusWindowOpening(BASE_OPENING, statusWindow, fill);
    assert.equal(opening, `${BASE_OPENING}\n<hud 날짜="3월 2일 월요일" 시간="16:10"/>`);
    assert.equal(parseAssistantText(opening, { statusWindow: true }).body, parseAssistantText(BASE_OPENING, { statusWindow: true }).body);
    assert.deepEqual(readStatusWindow(opening, activeStatusWindow(statusWindow, fill)), { day: "3월 2일 월요일", time: "16:10" });
  });

  it("시작 값이 하나도 없거나 첫 장면이 없으면 첫 장면을 그대로 둔다", () => {
    const noInitial = { ...statusWindow, fields: statusWindow.fields.map(({ id, label, hint }) => ({ id, label, hint })) };
    assert.equal(withStatusWindowOpening(BASE_OPENING, noInitial, fill), BASE_OPENING);
    assert.equal(withStatusWindowOpening("", statusWindow, fill), "");
  });
});
