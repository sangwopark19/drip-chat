import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { comparableDraft, storedChatSettings, storedImages, storedScenarios } from "@/app/(main)/character/stored-draft";
import {
  changedFields,
  checkDraft,
  draftFromCharacter,
  draftFromUnknown,
  emptyDraft,
  emptyScenario,
  pruneDraft,
  publishRequirements,
  type CharacterDraft,
  type DraftCommand,
} from "@/lib/validation/character";

/** 등록 필수 항목을 모두 채운 초안 */
function fullDraft(commands?: DraftCommand[]): CharacterDraft {
  const base = emptyDraft();
  return {
    ...base,
    name: "한서린",
    description: "법무팀 에이스와의 비밀 연애",
    systemPrompt: "# 캐릭터 시트: 한서린",
    images: [{ id: "img0", url: "/files/a.png", emotion: "표지", code: "cover" }],
    scenarios: [{ ...emptyScenario("기본 설정"), id: "s0", situation: "회의실에서 마주친다.", firstMessage: "\"또 너야?\"" }],
    visibility: "public",
    categoryId: "romance",
    tags: ["순애"],
    recommendedModel: "deepseek-v4-flash",
    chatSettings: { ...base.chatSettings, ...(commands ? { commands } : {}) },
  };
}

const cmd = (name: string, over: Partial<DraftCommand> = {}): DraftCommand => ({
  id: `id-${name || Math.random()}`,
  name,
  description: "설명",
  instruction: "지시",
  ...over,
});

const problemOf = (draft: unknown, publish = false) => {
  const checked = checkDraft(draft, { publish });
  return checked.ok ? null : checked;
};

describe("단축어 검증", () => {
  it("단축어가 없는 이전 작품도 그대로 통과한다", () => {
    assert.equal(checkDraft(fullDraft(), { publish: true }).ok, true);
  });

  it("단축어 30개까지 받고 31개면 한국어 오류를 기타 설정 탭에 보여 준다", () => {
    const thirty = Array.from({ length: 30 }, (_, i) => cmd(`단축${i}`));
    assert.equal(checkDraft(fullDraft(thirty), { publish: true }).ok, true);
    const problem = problemOf(fullDraft([...thirty, cmd("서른하나")]));
    assert.equal(problem?.message, "단축어는 최대 30개까지 만들 수 있어요");
    assert.equal(problem?.tab, "other");
  });

  it("이름 길이·글자·기본 단축어·겹침을 막고 칸 위치를 알려 준다", () => {
    const cases: [string, RegExp][] = [
      ["가".repeat(13), /12자/],
      ["챕터_2", /한글·영문·숫자/],
      ["시간경과", /기본 단축어/],
      ["npc생성", /기본 단축어/],
    ];
    for (const [name, message] of cases) {
      const problem = problemOf(fullDraft([cmd(name)]));
      assert.match(problem?.message ?? "", message, name);
      assert.equal(problem?.field, "commandName", name);
      assert.equal(problem?.index, 0, name);
    }
    const dup = problemOf(fullDraft([cmd("엔딩"), cmd("ENDING"), cmd("엔딩", { id: "other" })]));
    assert.match(dup?.message ?? "", /이미 있어요/);
    assert.equal(dup?.index, 2);
  });

  it("앞의 /와 띄어쓰기는 저장할 때 뺀다", () => {
    const checked = checkDraft(fullDraft([cmd("/챕터 2")]), { publish: true });
    assert.ok(checked.ok);
    assert.equal(checked.data.chatSettings.commands?.[0].name, "챕터2");
  });

  it("설명 40자·지시 2,000자를 넘으면 막는다", () => {
    assert.match(problemOf(fullDraft([cmd("a", { description: "설".repeat(41) })]))?.message ?? "", /단축어 설명: 최대 40자/);
    const long = problemOf(fullDraft([cmd("a", { instruction: "지".repeat(2_001) })]));
    assert.match(long?.message ?? "", /단축어 지시: 최대 2,000자/);
    assert.equal(long?.field, "commandInstruction");
    assert.equal(checkDraft(fullDraft([cmd("a", { description: "설".repeat(40), instruction: "지".repeat(2_000) })]), { publish: true }).ok, true);
  });

  it("쓰다 만 단축어는 임시 저장되고, 등록할 때 이름·지시를 채우게 한다", () => {
    const draft = fullDraft([cmd("", { instruction: "" , description: "설명만" }), cmd("엔딩", { instruction: "" })]);
    assert.equal(checkDraft(draft, { publish: false }).ok, true);
    const problems = publishRequirements(pruneDraft(draft));
    assert.deepEqual(
      problems.map((p) => [p.tab, p.field, p.index]),
      [
        ["other", "commandName", 0],
        ["other", "commandInstruction", 0],
        ["other", "commandInstruction", 1],
      ],
    );
  });

  it("완전히 빈 단축어는 저장할 때 버린다", () => {
    const checked = checkDraft(fullDraft([cmd("", { description: "", instruction: "" }), cmd("엔딩")]), { publish: true });
    assert.ok(checked.ok);
    assert.deepEqual(checked.data.chatSettings.commands?.map((c) => c.name), ["엔딩"]);
  });
});

/** 초안을 저장했다가 다시 읽은 캐릭터 값 */
function savedFrom(draft: CharacterDraft) {
  return {
    ...draft,
    images: storedImages(draft.images),
    scenarios: storedScenarios(draft.scenarios, draft.details),
    chatSettings: storedChatSettings(draft.chatSettings),
  };
}

describe("단축어 저장·불러오기", () => {
  const commands = [cmd("챕터2", { id: "c1" }), cmd("엔딩", { id: "c2", description: "" })];

  it("저장 값에 단축어를 같은 키 순서로 남기고, 없으면 키를 두지 않는다", () => {
    assert.deepEqual(storedChatSettings({ commands }).commands, [
      { id: "c1", name: "챕터2", description: "설명", instruction: "지시" },
      { id: "c2", name: "엔딩", description: "", instruction: "지시" },
    ]);
    assert.equal("commands" in storedChatSettings({ commands: [] }), false);
    assert.equal("commands" in storedChatSettings({}), false);
  });

  it("DB 값에서 편집 초안으로 되살리고, 수정 등록 비교에서 단축어 변경을 잡는다", () => {
    const draft = fullDraft(commands);
    const saved = draftFromCharacter(savedFrom(draft));
    assert.deepEqual(saved.chatSettings.commands, commands);
    assert.deepEqual(changedFields(comparableDraft(saved), comparableDraft(draft)), []);
    const edited = fullDraft([{ ...commands[0], instruction: "바뀐 지시" }, commands[1]]);
    assert.deepEqual(changedFields(comparableDraft(saved), comparableDraft(edited)), ["commands"]);
    const legacy = draftFromCharacter(savedFrom(fullDraft()));
    assert.equal(legacy.chatSettings.commands, undefined);
    assert.deepEqual(changedFields(comparableDraft(legacy), comparableDraft(fullDraft())), []);
  });

  it("임시 저장 스냅샷에서도 단축어를 되살린다", () => {
    const restored = draftFromUnknown(JSON.parse(JSON.stringify(fullDraft(commands))));
    assert.deepEqual(restored.chatSettings.commands, commands);
  });
});
