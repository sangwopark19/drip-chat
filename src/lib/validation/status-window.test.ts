import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { comparableDraft, storedChatSettings } from "@/app/(main)/character/stored-draft";
import { activeStatusWindow, STATUS_WINDOW_LIMITS } from "@/lib/status-window";
import {
  changedFields,
  checkDraft,
  draftFromCharacter,
  draftFromUnknown,
  emptyDraft,
  emptyScenario,
  publishRequirements,
  tabForPath,
  type CharacterDraft,
} from "@/lib/validation/character";
import {
  defaultStatusFields,
  newStatusFieldId,
  STATUS_WINDOW_FIELD_REQUIRED,
  STATUS_WINDOW_NAME_REQUIRED,
  statusWindowFrom,
  statusWindowRequirements,
  statusWindowSchema,
  storedStatusWindow,
  withKnownCommands,
  type DraftStatusWindow,
} from "@/lib/validation/status-window";
import { STATUS_TEMPLATE_LIMITS } from "@/lib/status-template";

/*
 * 고정 상태창 설정 검증 (chatSettings.statusWindow). 실행: pnpm test
 */

const valid: DraftStatusWindow = {
  enabled: true,
  title: "오늘의 기록",
  fields: [
    { id: "day", label: "날짜", hint: "M월 D일 요일", initial: "3월 2일 월요일" },
    { id: "time", label: "시간", hint: "HH:MM" },
    { id: "love", label: "호감도", initial: "30" },
  ],
};

const field = (over: Partial<DraftStatusWindow["fields"][number]> = {}) => ({ id: "a1", label: "호감도", ...over });
const messagesOf = (input: unknown) => {
  const parsed = statusWindowSchema.safeParse(input);
  return parsed.success ? [] : parsed.error.issues.map((issue) => issue.message);
};

/** 등록 필수 항목을 모두 채운 초안 */
function fullDraft(statusWindow?: DraftStatusWindow): CharacterDraft {
  const base = emptyDraft();
  return {
    ...base,
    name: "한서린",
    description: "법무팀 에이스와의 비밀 연애",
    systemPrompt: "# 캐릭터 시트: 한서린",
    images: [{ id: "img0", url: "/files/a.png", emotion: "표지", code: "cover" }],
    scenarios: [{ ...emptyScenario("기본 설정"), id: "s0", situation: "회의실에서 마주친다.", firstMessage: '"또 너야?"' }],
    visibility: "public",
    categoryId: "romance",
    tags: ["순애"],
    recommendedModel: "deepseek-v4-flash",
    chatSettings: { ...base.chatSettings, ...(statusWindow ? { statusWindow } : {}) },
  };
}

describe("고정 상태창 설정 스키마", () => {
  it("올바른 설정은 그대로 통과하고 앞뒤 공백을 뗀다", () => {
    assert.deepEqual(statusWindowSchema.parse(valid), valid);
    const parsed = statusWindowSchema.parse({ enabled: true, title: "  기록 ", fields: [{ id: "a1", label: " 호감도 ", hint: " 숫자 ", initial: " 30 " }] });
    assert.deepEqual(parsed, { enabled: true, title: "기록", fields: [{ id: "a1", label: "호감도", hint: "숫자", initial: "30" }] });
  });

  it("제목 20자·이름 12자·값 규칙 60자·시작 값 40자·항목 16개까지다", () => {
    const L = STATUS_WINDOW_LIMITS;
    const at = (over: Partial<DraftStatusWindow>) => messagesOf({ ...valid, ...over });
    assert.deepEqual(at({ title: "가".repeat(L.title) }), []);
    assert.deepEqual(at({ title: "가".repeat(L.title + 1) }), ["상태창 제목: 최대 20자까지 입력할 수 있어요"]);
    assert.deepEqual(at({ fields: [field({ label: "가".repeat(L.label) })] }), []);
    assert.deepEqual(at({ fields: [field({ label: "가".repeat(L.label + 1) })] }), ["상태창 항목 이름: 최대 12자까지 입력할 수 있어요"]);
    assert.deepEqual(at({ fields: [field({ hint: "가".repeat(L.hint + 1) })] }), ["상태창 값 규칙: 최대 60자까지 입력할 수 있어요"]);
    assert.deepEqual(at({ fields: [field({ initial: "가".repeat(L.initial + 1) })] }), ["상태창 시작 값: 최대 40자까지 입력할 수 있어요"]);
    const many = (count: number) => Array.from({ length: count }, (_, i) => field({ id: `f${i}`, label: `항목${i}` }));
    assert.deepEqual(at({ fields: many(L.fields) }), []);
    assert.deepEqual(at({ fields: many(L.fields + 1) }), ["상태창 항목은 16개까지 만들 수 있어요"]);
  });

  it("항목 이름에는 태그를 깨는 글자와 {{ }}를 쓸 수 없다", () => {
    for (const label of ['호"감', "호'감", "호=감", "호<감", "호>감", "호/감", "호\\감", "{{char}}"]) {
      assert.deepEqual(messagesOf({ ...valid, fields: [field({ label })] }), ["상태창 항목 이름에는 따옴표와 = < > / \\ { } 를 쓸 수 없어요"], label);
    }
    assert.deepEqual(messagesOf({ ...valid, fields: [field({ label: "HP·MP (현재)" })] }), []);
  });

  it("이름이 겹치면 알려 준다 (띄어쓰기·대소문자만 다른 이름도 같은 이름이다)", () => {
    const pair = (a: string, b: string) => messagesOf({ ...valid, fields: [field({ id: "a1", label: a }), field({ id: "a2", label: b })] });
    assert.deepEqual(pair("호감도", "호감도"), ["상태창 항목 이름이 겹쳐요: 호감도"]);
    assert.deepEqual(pair("현재 위치", "현재위치"), ["상태창 항목 이름이 겹쳐요: 현재위치"]);
    assert.deepEqual(pair("HP", "hp"), ["상태창 항목 이름이 겹쳐요: hp"]);
    assert.deepEqual(pair("호감도", "신뢰도"), []);
  });

  it("항목 ID는 영문·숫자여야 하고 겹치면 안 된다", () => {
    assert.deepEqual(messagesOf({ ...valid, fields: [field({ id: "a b" })] }), ["상태창 항목을 지우고 다시 추가해 주세요"]);
    assert.deepEqual(messagesOf({ ...valid, fields: [field({ label: "하나" }), field({ label: "둘" })] }), ["상태창 항목을 지우고 다시 추가해 주세요"]);
  });

  it("시작 값은 모두 합쳐 300자까지다", () => {
    const rows = (chars: number) => Array.from({ length: 8 }, (_, i) => field({ id: `f${i}`, label: `항목${i}`, initial: "가".repeat(chars) }));
    assert.deepEqual(messagesOf({ ...valid, fields: rows(37) }), []);
    assert.deepEqual(messagesOf({ ...valid, fields: rows(38) }), ["상태창 시작 값은 모두 합쳐 300자까지 입력할 수 있어요"]);
  });

  it("모양이 틀리면 거절한다", () => {
    assert.equal(statusWindowSchema.safeParse({ enabled: "yes", fields: [] }).success, false);
    assert.equal(statusWindowSchema.safeParse({ enabled: true }).success, false);
    assert.equal(statusWindowSchema.safeParse({ enabled: true, fields: [{ id: "a1" }] }).success, false);
  });

  it("이름·값 규칙·시작 값이 모두 빈 줄은 버린다 (쓰다 만 줄은 임시 저장에 남긴다)", () => {
    const parsed = statusWindowSchema.parse({ enabled: true, fields: [field({ id: "a1", label: " " }), field({ id: "a2", label: "", hint: "숫자" }), field({ id: "a3" })] });
    assert.deepEqual(
      parsed.fields.map((f) => f.id),
      ["a2", "a3"],
    );
  });
});

describe("등록할 때의 고정 상태창 확인", () => {
  it("켜 두었으면 이름 있는 항목이 하나 이상 있어야 한다", () => {
    assert.deepEqual(statusWindowRequirements({ enabled: true, fields: [] }), [STATUS_WINDOW_FIELD_REQUIRED]);
    assert.deepEqual(statusWindowRequirements({ enabled: true, fields: [field({ label: "" })] }), [STATUS_WINDOW_FIELD_REQUIRED]);
    assert.deepEqual(statusWindowRequirements(valid), []);
  });

  it("내용을 쓴 줄에는 이름이 있어야 한다", () => {
    assert.deepEqual(statusWindowRequirements({ enabled: true, fields: [field(), field({ id: "a2", label: "", initial: "30" })] }), [STATUS_WINDOW_NAME_REQUIRED]);
  });

  it("꺼져 있거나 설정이 없으면 확인하지 않는다", () => {
    assert.deepEqual(statusWindowRequirements({ enabled: false, fields: [field({ label: "", hint: "숫자" })] }), []);
    assert.deepEqual(statusWindowRequirements(undefined), []);
  });

  it("문제는 캐릭터 설정 탭에 알려 주고, 임시 저장은 막지 않는다", () => {
    const draft = fullDraft({ enabled: true, fields: [] });
    assert.equal(checkDraft(draft, { publish: false }).ok, true);
    assert.deepEqual(publishRequirements(draft), [{ tab: "details", message: STATUS_WINDOW_FIELD_REQUIRED }]);
    const checked = checkDraft(draft, { publish: true });
    assert.equal(checked.ok, false);
    assert.equal(!checked.ok && checked.message, "캐릭터 설정 탭의 필수 항목을 입력해 주세요");
    assert.equal(checkDraft(fullDraft(valid), { publish: true }).ok, true);
    assert.equal(checkDraft(fullDraft(), { publish: true }).ok, true);
  });

  it("스키마 문제도 캐릭터 설정 탭으로 보낸다", () => {
    assert.equal(tabForPath(["chatSettings", "statusWindow", "fields", 0, "label"]), "details");
    const checked = checkDraft(fullDraft({ enabled: true, fields: [field({ label: "가".repeat(13) })] }), { publish: false });
    assert.equal(checked.ok, false);
    assert.deepEqual(!checked.ok && { tab: checked.tab, message: checked.message }, { tab: "details", message: "상태창 항목 이름: 최대 12자까지 입력할 수 있어요" });
  });
});

describe("고정 상태창 저장 형식", () => {
  it("늘 같은 키 순서로, 빈 제목·값 규칙·시작 값과 빈 줄은 빼고 저장한다", () => {
    const stored = storedStatusWindow({
      fields: [{ initial: "30", hint: "", label: "호감도", id: "a1" }, field({ id: "a2", label: "", hint: "", initial: "" })],
      title: "",
      enabled: true,
    });
    assert.equal(JSON.stringify(stored), '{"enabled":true,"fields":[{"id":"a1","label":"호감도","initial":"30"}]}');
  });

  it("꺼져 있고 항목도 없으면 설정을 남기지 않고, 꺼 두어도 만든 항목은 남긴다", () => {
    assert.equal(storedStatusWindow({ enabled: false, fields: [] }), undefined);
    assert.equal(storedStatusWindow(undefined), undefined);
    assert.deepEqual(storedStatusWindow({ ...valid, enabled: false }), { ...valid, enabled: false });
  });

  it("캐릭터에 저장하고 다시 편집 초안으로 불러와도 그대로다", () => {
    const settings = storedChatSettings(fullDraft(valid).chatSettings);
    assert.deepEqual(settings.statusWindow, valid);
    assert.equal("statusWindow" in storedChatSettings(fullDraft().chatSettings), false);

    const saved = { ...fullDraft(), details: {}, scenarios: [], keywordBooks: [], images: [], tags: [], chatSettings: settings, systemTemplate: "default" };
    assert.deepEqual(draftFromCharacter(saved).chatSettings.statusWindow, valid);
    assert.equal("statusWindow" in draftFromCharacter({ ...saved, chatSettings: {} }).chatSettings, false);
    // 저장된 설정으로 실제 상태창을 만들 수 있다.
    assert.deepEqual(
      activeStatusWindow(settings.statusWindow)?.fields.map((f) => f.key),
      ["날짜", "시간", "호감도"],
    );
  });

  it("임시 저장본·가져온 초안에서도 남기고, 읽을 수 없는 설정은 버린다", () => {
    assert.deepEqual(draftFromUnknown(fullDraft(valid)).chatSettings.statusWindow, valid);
    assert.equal(statusWindowFrom({ enabled: true, fields: "x" }), undefined);
    const broken = draftFromUnknown({ ...fullDraft(), chatSettings: { statusWindow: { enabled: true, fields: [{ id: "a b", label: "x" }] } } });
    assert.equal(broken.chatSettings.statusWindow, undefined);
    assert.equal(broken.name, "한서린");
  });

  it("수정 등록의 바뀐 항목에 '고정 상태창'이 나온다 (저장 형식이 같으면 바뀌지 않은 것으로 본다)", () => {
    const before = comparableDraft(fullDraft());
    assert.deepEqual(changedFields(before, comparableDraft(fullDraft(valid))), ["statusWindow"]);
    assert.deepEqual(changedFields(before, comparableDraft(fullDraft({ enabled: false, fields: [] }))), []);
    const typed: DraftStatusWindow = { ...valid, title: "오늘의 기록", fields: valid.fields.map((f) => ({ initial: f.initial ?? "", hint: f.hint ?? "", label: f.label, id: f.id })) };
    assert.deepEqual(changedFields(comparableDraft(fullDraft(valid)), comparableDraft(fullDraft(typed))), []);
    assert.deepEqual(changedFields(comparableDraft(fullDraft(valid)), comparableDraft(fullDraft({ ...valid, enabled: false }))), ["statusWindow"]);
  });
});

describe("새 항목", () => {
  it("항목 ID는 영문·숫자 8자이고 이미 쓴 ID와 겹치지 않는다", () => {
    const ids = new Set<string>();
    for (let i = 0; i < 200; i++) {
      const id = newStatusFieldId(ids);
      assert.match(id, /^[a-z0-9]{8}$/);
      assert.equal(ids.has(id), false);
      ids.add(id);
    }
  });

  it("처음 켜면 넣어 두는 날짜·시간 항목은 그대로 등록할 수 있다", () => {
    const window = { enabled: true, fields: defaultStatusFields() };
    assert.deepEqual(messagesOf(window), []);
    assert.deepEqual(statusWindowRequirements(window), []);
    assert.deepEqual(
      window.fields.map((f) => f.label),
      ["날짜", "시간"],
    );
    // 시작 값은 시작 설정의 날짜·시간에서 가져오게 미리 고른다
    assert.deepEqual(
      window.fields.map((f) => f.source),
      ["date", "time"],
    );
  });
});

describe("시작 값 출처 저장", () => {
  it("출처는 저장하고, 없으면 키를 두지 않는다 (이전 설정은 직접 입력)", () => {
    const stored = storedStatusWindow({
      enabled: true,
      fields: [
        { id: "a1", label: "날짜", initial: "1일", source: "date" },
        { id: "a2", label: "호감도", initial: "30" },
      ],
    });
    assert.equal(
      JSON.stringify(stored),
      '{"enabled":true,"fields":[{"id":"a1","label":"날짜","initial":"1일","source":"date"},{"id":"a2","label":"호감도","initial":"30"}]}',
    );
  });

  it("모르는 출처는 직접 입력으로 읽고 설정을 버리지 않는다", () => {
    const loaded = statusWindowFrom({ enabled: true, fields: [{ id: "a1", label: "날짜", source: "weather" }] });
    assert.deepEqual(loaded, { enabled: true, fields: [{ id: "a1", label: "날짜" }] });
  });

  it("출처만 고르고 이름을 비운 항목은 등록할 때 이름을 요구한다", () => {
    const window = { enabled: true, fields: [field({ id: "a1", label: "날짜" }), field({ id: "a2", label: "", source: "location" })] };
    assert.deepEqual(statusWindowRequirements(window), [STATUS_WINDOW_NAME_REQUIRED]);
  });
});

describe("단축어 버튼 묶음·HTML 디자인 저장", () => {
  const COMMANDS = [
    { id: "k1", name: "기록확인", description: "지금까지의 기록", instruction: "기록을 정리해 보여 준다." },
    { id: "k2", name: "다음날", description: "", instruction: "다음 날 아침으로 넘긴다." },
  ];
  const designed: DraftStatusWindow = {
    ...valid,
    buttons: [{ id: "g1", label: "기록", commands: ["k1", "k2"] }],
    template: '<div style="padding:8px">호감도 {{호감도}}</div>',
  };

  it("묶음 6개·묶음 이름 12자·HTML 30,000자까지다", () => {
    const group = (i: number) => ({ id: `g${i}`, label: "", commands: ["k1"] });
    assert.deepEqual(messagesOf({ ...valid, buttons: Array.from({ length: 7 }, (_, i) => group(i)) }), ["단축어 버튼 묶음은 6개까지 만들 수 있어요"]);
    assert.deepEqual(messagesOf({ ...valid, buttons: [{ ...group(0), label: "가".repeat(13) }] }), ["단축어 버튼 묶음 이름: 최대 12자까지 입력할 수 있어요"]);
    assert.deepEqual(messagesOf({ ...valid, template: "a".repeat(STATUS_TEMPLATE_LIMITS.chars + 1) }), ["상태창 HTML은 30,000자까지 입력할 수 있어요"]);
    assert.deepEqual(messagesOf(designed), []);
  });

  it("단축어를 고르지 않은 묶음·빈 HTML은 저장하지 않고, 겹친 단축어는 한 번만 둔다", () => {
    const stored = storedStatusWindow({
      ...valid,
      buttons: [
        { id: "g1", label: " 기록 ", commands: ["k1", "k1"] },
        { id: "g2", label: "빈 묶음", commands: [] },
      ],
      template: "   ",
    });
    assert.deepEqual(stored?.buttons, [{ id: "g1", label: "기록", commands: ["k1"] }]);
    assert.equal(stored && "template" in stored, false);
  });

  it("캐릭터에 저장하면 지운 단축어 id를 빼고, 다시 불러와도 그대로다", () => {
    const draft = fullDraft({ ...designed, buttons: [{ id: "g1", label: "기록", commands: ["k1", "gone"] }] });
    draft.chatSettings = { ...draft.chatSettings, commands: COMMANDS };
    const settings = storedChatSettings(draft.chatSettings);
    assert.deepEqual(settings.statusWindow?.buttons, [{ id: "g1", label: "기록", commands: ["k1"] }]);
    assert.equal(settings.statusWindow?.template, designed.template);

    const saved = { ...fullDraft(), details: {}, scenarios: [], keywordBooks: [], images: [], tags: [], chatSettings: settings, systemTemplate: "default" };
    assert.deepEqual(draftFromCharacter(saved).chatSettings.statusWindow, settings.statusWindow);
  });

  it("단축어를 모두 지운 묶음은 통째로 뺀다", () => {
    const stored = withKnownCommands({ enabled: true, fields: [], buttons: [{ id: "g1", commands: ["gone"] }] }, new Set(["k1"]));
    assert.deepEqual(stored, { enabled: true, fields: [] });
  });

  it("버튼·HTML을 바꾸면 수정 등록의 바뀐 항목에 '고정 상태창'이 나온다", () => {
    const base = fullDraft(valid);
    base.chatSettings = { ...base.chatSettings, commands: COMMANDS };
    const next = fullDraft(designed);
    next.chatSettings = { ...next.chatSettings, commands: COMMANDS };
    assert.deepEqual(changedFields(comparableDraft(base), comparableDraft(next)), ["statusWindow"]);
  });

  it("버튼·HTML만 있고 꺼 둔 설정도 남긴다", () => {
    const stored = storedStatusWindow({ enabled: false, fields: [], template: "<b>x</b>" });
    assert.deepEqual(stored, { enabled: false, fields: [], template: "<b>x</b>" });
  });
});
