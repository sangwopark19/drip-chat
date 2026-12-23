import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { CastMember, StartingScenario } from "@/db/schema";
import { buildSystemPrompt, buildTurnContext, mainSpeakerName, scenarioOpening, withFormatReminder, withSpeakerFormat, type PromptCharacter, type PromptTurn } from "@/lib/ai/prompt";
import { parseAssistantText } from "@/lib/chat-format";
import { parseSpeakerMarkers } from "@/lib/cast-format";

const member = (id: string, name: string, extra: Partial<CastMember> = {}): CastMember => ({
  id,
  name,
  aliases: [],
  keywords: [],
  role: "",
  profile: "",
  speech: "",
  relations: "",
  ...extra,
});
const cast = [
  member("a", "민재", { aliases: ["회장"], role: "학생회장. {{user}}의 선배", profile: "민재만 아는 비밀이 있다.", speech: '"그래."' }),
  member("b", "서윤", { role: "부회장", profile: "서윤은 꼼꼼하다." }),
  member("c", "도현", { profile: "도현은 농구부다." }),
];
const base: PromptCharacter = {
  name: "청운고 학생회",
  description: "학생회 이야기",
  systemPrompt: "청운고는 바닷가 언덕에 있다.",
  systemTemplate: "simulation",
  details: {},
  images: [{ id: "1", url: "/a.webp", emotion: "기본" }],
  keywordBooks: [],
};
const character: PromptCharacter = { ...base, cast };
const scenario: StartingScenario = {
  id: "s1",
  title: "기본 설정",
  situation: "방과 후 학생회실.",
  firstMessage: '*문이 열린다.* "왔어?"',
  date: "5월 2일",
  location: "학생회실",
  playGuide: "",
  replySuggestions: [],
  castIds: ["b"],
  firstSpeakerId: "a",
};
const persona = { name: "지우", description: "" };
const input = { character, scenario, persona, adultLevel: null, replyChars: 1500 };
const sections = (prompt: string) => prompt.split("\n\n").filter((s) => s.startsWith("# ")).map((s) => s.split("\n")[0]);

describe("인물 카드가 있는 작품의 시스템 프롬프트", () => {
  it("명단은 캐릭터 설정 바로 뒤, 시작 상황 앞에 전원을 넣고 카드 본문은 넣지 않는다", () => {
    const prompt = buildSystemPrompt(input);
    assert.deepEqual(sections(prompt), [
      "# 플랫폼 규칙 (가장 우선)",
      "# 캐릭터 정보",
      "# 캐릭터 상세 설정",
      "# 등장인물 목록",
      "# 시작 상황",
      "# 상대(지우) 정보",
      "# 출력 형식",
    ]);
    assert.match(prompt, /^- 민재 \(별명: 회장\): 학생회장\. 지우의 선배$/m);
    assert.match(prompt, /^- 서윤: 부회장$/m);
    assert.match(prompt, /^- 도현$/m);
    assert.match(prompt, /마지막 사용자 메시지 뒤 <context>의 '이번 장면 인물'/);
    assert.doesNotMatch(prompt, /민재만 아는 비밀/);
    assert.doesNotMatch(prompt, /# 이번 장면 인물/);
  });

  it("커스텀 템플릿은 제작자 프롬프트 바로 뒤에 둔다", () => {
    const prompt = buildSystemPrompt({ ...input, character: { ...character, systemTemplate: "custom" } });
    assert.deepEqual(sections(prompt).slice(1, 4), ["# 제작자 프롬프트", "# 등장인물 목록", "# 시작 상황"]);
  });

  it("상태 태그에 cast를 쓰게 하고 대사 앞 화자 표시를 지시한다", () => {
    const prompt = buildSystemPrompt(input);
    assert.match(prompt, /<status date="이야기 속 날짜·시간" location="현재 장소" emotion="감정" cast="지금 장면에 있는 인물"\/>/);
    assert.match(prompt, /^- cast 값에는 .*\(예: cast="민재,서윤"\)\. .*cast=""로 쓰고, 목록에 없는 이름은 넣지 않는다\.$/m);
    assert.match(prompt, /^- 큰따옴표 대사 앞에는 누가 말하는지 @이름@ 으로 표시한다 \(예: @민재@ "…"\)\./m);
    assert.match(prompt, /시스템이 덧붙인 자료\(이번 장면 인물·관련 설정·떠올린 기억·특별 지시\)다/);
  });

  it("카드가 없어도 채팅 대사는 화자를 지정하고 이용자 몫은 사칭을 켰을 때만 허용한다", () => {
    const single = { ...input, character: { ...character, cast: [] } };
    const off = buildSystemPrompt(single);
    assert.match(off, /@이름@/);
    assert.match(off, /작품 제목 대신 실제로 말하는 인물/);
    assert.match(off, /표정·몸짓·짧은 맞장구도 지어내지 않는다/);
    assert.doesNotMatch(off, /@이용자@/);
    const on = buildSystemPrompt({ ...single, impersonation: true });
    assert.match(on, /@이용자@/);
    assert.doesNotMatch(on, /이용자 몫은 쓰지 않는다/);
  });

  it("소설 모드는 화자 표시를 지시하지 않는다 (cast는 그대로 쓴다)", () => {
    const prompt = buildSystemPrompt({ ...input, storyMode: true });
    assert.doesNotMatch(prompt, /@이름@/);
    assert.match(prompt, /cast="지금 장면에 있는 인물"/);
  });

  it("system 배치면 불러온 카드를 프롬프트 맨 끝(메모리북 뒤)에 붙이고 명단의 안내도 바꾼다", () => {
    const prompt = buildSystemPrompt({ ...input, memoryBook: "줄거리", castPlacement: "system", castCards: [cast[0], cast[2]] });
    assert.deepEqual(sections(prompt).slice(-2), ["# 메모리북 (지금까지의 줄거리, 반드시 일관성 유지)", "# 이번 장면 인물 (등장인물 목록 중 지금 장면에 있거나 방금 언급된 인물의 설정)"]);
    assert.match(prompt, /이 프롬프트 맨 끝의 '이번 장면 인물'/);
    assert.match(prompt, /## 민재\n\[인물 설정\]\n민재만 아는 비밀이 있다\.\n\[말투·대표 대사\]\n"그래\."/);
    assert.match(prompt, /## 도현\n\[인물 설정\]\n도현은 농구부다\./);
    assert.doesNotMatch(prompt, /서윤은 꼼꼼하다/);
    assert.match(prompt, /시스템이 덧붙인 자료\(관련 설정·떠올린 기억·특별 지시\)다/);
    // context 배치(기본)에서는 castCards를 넘겨도 시스템 프롬프트에 넣지 않는다.
    assert.doesNotMatch(buildSystemPrompt({ ...input, castCards: [cast[0]] }), /# 이번 장면 인물/);
  });

  it("인물 카드가 비어 있으면(cast: []) 없는 작품과 글자 그대로 같다", () => {
    for (const storyMode of [false, true]) {
      assert.equal(buildSystemPrompt({ ...input, storyMode, character: { ...base, cast: [] } }), buildSystemPrompt({ ...input, storyMode, character: base }));
      assert.equal(buildSystemPrompt({ ...input, storyMode, character: { ...base, cast: null } }), buildSystemPrompt({ ...input, storyMode, character: base }));
    }
  });
});

describe("인물 카드가 있는 작품의 턴 문맥·형식 리마인더", () => {
  const turn = { keywordBooks: [], names: { user: "지우", char: "청운고 학생회" }, history: [] };

  it("카드 본문은 고정 설정 뒤, 로어북 앞에 둔다", () => {
    const context = buildTurnContext({
      ...turn,
      userGender: "male",
      castCards: [cast[0], cast[1]],
      appliedLore: [{ id: "k", keywords: ["옥상"], content: "옥상은 잠겨 있다." }],
      memories: ["지난주에 만났다."],
      turnInstruction: "짧게 답한다.",
    });
    assert.deepEqual(sections(context), [
      "# 고정 설정",
      "# 이번 장면 인물 (등장인물 목록 중 지금 장면에 있거나 방금 언급된 인물의 설정)",
      "# 관련 설정 (로어북)",
      "# 떠올린 기억 (오래전 대화 요약, 시간순)",
      "# 이번 답변 특별 지시 (사용자 요청)",
    ]);
    assert.match(context, /## 민재\n\[인물 설정\]\n민재만 아는 비밀이 있다\./);
    assert.match(context, /## 서윤\n\[인물 설정\]\n서윤은 꼼꼼하다\./);
    assert.equal(buildTurnContext({ ...turn, castCards: [] }), "");
  });

  it("리마인더는 cast 이름 목록과 화자 표시를 다시 알린다", () => {
    const turns = [{ role: "user" as const, content: "안녕" }];
    const [reminded] = withFormatReminder(turns, [], { cast, speakerMarkers: true });
    assert.equal(
      reminded.content,
      '안녕\n\n(형식: 답변 첫 줄에 <status date="…" location="…" emotion="…" cast="…"/> 태그를 먼저 쓰고 둘째 줄부터 본문, cast는 지금 장면에 있는 인물만 민재·서윤·도현 중에서 쉼표로 구분(없으면 비움), 대사 앞에 @말하는 인물 이름@)',
    );
    // 소설 모드: cast만.
    assert.doesNotMatch(withFormatReminder(turns, [], { cast, speakerMarkers: false })[0].content, /@/);
    assert.match(withFormatReminder(turns, [], { cast: [], speakerMarkers: true })[0].content, /@말하는 인물 이름@/);
  });
});

describe("바로 앞 답변의 형식을 따라 하는 모델의 기록 (withSpeakerFormat)", () => {
  const LUNA = "openai-gpt-6-luna";
  const status = '<status date="5월 2일" location="학생회실" emotion="기본"/>\n';
  const turns: PromptTurn[] = [
    { role: "assistant", content: `${status}*문이 열린다.*\n\n@민재@ "왔어?"` },
    { role: "user", content: '"안녕?"' },
    { role: "assistant", content: `${status}*의자를 민다.*\n\n"앉아."` },
    { role: "user", content: "앉는다." },
  ];

  it("Luna는 이름이 빠진 답변만 형식을 맞추고, 사용자 글과 이름이 있는 답변은 그대로 둔다", () => {
    const sent = withSpeakerFormat(turns, LUNA);
    assert.deepEqual([sent[0], sent[1], sent[3]], [turns[0], turns[1], turns[3]]);
    assert.equal(sent[2].content, `${status}*의자를 민다.*\n\n@미상@ "앉아."`);
    assert.equal(turns[2].content, `${status}*의자를 민다.*\n\n"앉아."`);
  });

  it("다른 모델은 받은 기록을 그대로 돌려준다", () => {
    for (const id of ["gemini-3-8-flash", "openai-gpt-61-terra", "openai-gpt-6-sol", "claude-sonnet-5-5", "gemini-4-carbon"]) {
      assert.equal(withSpeakerFormat(turns, id), turns, id);
    }
  });

  it("다음 턴에도 앞부분이 글자까지 같아 앞 대화를 재사용한다", () => {
    const options = { speakerMarkers: true, placement: "system" as const };
    const now = withFormatReminder(withSpeakerFormat(turns, LUNA), [], options);
    const next = withFormatReminder(
      withSpeakerFormat([...turns, { role: "assistant", content: `${status}"그래."` }, { role: "user", content: "응" }], LUNA),
      [],
      options,
    );
    assert.deepEqual(next.slice(0, turns.length), now.slice(0, turns.length));
  });
});

describe("인물 카드가 있는 작품의 첫 장면", () => {
  const names = { user: "지우", char: "청운고 학생회" };

  it("상태 태그에 시작 장면 등장인물(첫 대사 화자 포함)을 넣고 첫 대사에 화자 표시를 붙인다", () => {
    const opening = scenarioOpening(scenario, names, base.images, { cast });
    assert.equal(opening, '<status date="5월 2일" location="학생회실" emotion="기본" cast="민재,서윤"/>\n방과 후 학생회실.\n\n*문이 열린다.* @민재@ "왔어?"');
    assert.deepEqual(parseAssistantText(opening).meta.cast, ["민재", "서윤"]);
    assert.deepEqual(parseSpeakerMarkers(parseAssistantText(opening).body).at(-1), { speaker: "민재", text: '"왔어?"' });
  });

  it("첫 대사 화자를 정하지 않으면 캐릭터 본인(기본·1:1 템플릿만)이고, 시뮬레이션·커스텀은 붙이지 않는다", () => {
    const unset = { ...scenario, firstSpeakerId: undefined };
    assert.equal(mainSpeakerName({ name: "서하", systemTemplate: "default" }), "서하");
    assert.equal(mainSpeakerName({ name: "서하", systemTemplate: "roleplay" }), "서하");
    assert.equal(mainSpeakerName({ name: "청운고 학생회", systemTemplate: "simulation" }), undefined);
    assert.equal(mainSpeakerName({ name: "청운고 학생회", systemTemplate: "custom_plus" }), undefined);
    assert.match(scenarioOpening(unset, { user: "지우", char: "서하" }, [], { cast, mainSpeaker: "서하" }), /cast="서윤"\/>\n방과 후 학생회실\.\n\n\*문이 열린다\.\* @서하@ "왔어\?"$/);
    assert.match(scenarioOpening(unset, names, [], { cast }), /cast="서윤"\/>\n방과 후 학생회실\.\n\n\*문이 열린다\.\* "왔어\?"$/);
  });

  it("시작 장면 인물을 고르지 않아도 cast=\"\"로 형식을 보여 주고, 소설 모드는 화자 표시를 붙이지 않는다", () => {
    const plain = { ...scenario, castIds: undefined, firstSpeakerId: undefined };
    assert.match(scenarioOpening(plain, names, [], { cast }), /^<status date="5월 2일" location="학생회실" emotion="기본" cast=""\/>\n/);
    assert.equal(
      scenarioOpening(scenario, names, [], { cast, speakerMarkers: false }),
      '<status date="5월 2일" location="학생회실" emotion="기본" cast="민재,서윤"/>\n방과 후 학생회실.\n\n*문이 열린다.* "왔어?"',
    );
  });

  it("인물 카드가 없는 작품은 시작 설정에 인물 값이 남아 있어도 첫 장면이 지금과 같다", () => {
    const before = scenarioOpening({ ...scenario, castIds: undefined, firstSpeakerId: undefined }, names, base.images);
    assert.equal(scenarioOpening(scenario, names, base.images), before);
    assert.equal(scenarioOpening(scenario, names, base.images, { cast: [], mainSpeaker: "서하" }), before);
    assert.doesNotMatch(before, /cast=|@/);
    assert.match(scenarioOpening(scenario, names, [], { cast: [], mainSpeaker: "서하", speakerMarkers: true }), /@서하@ "왔어/);
  });
});
