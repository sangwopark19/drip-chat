import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { streamText } from "ai";
import { comparableDraft, storedChatSettings, storedImages, storedScenarios } from "@/app/(main)/character/stored-draft";
import { previewSetup, previewTurns } from "@/app/api/characters/preview/preview-draft";
import { buildSystemPrompt, withFormatReminder, type PromptTurn } from "@/lib/ai/prompt";
import { languageModel } from "@/lib/ai/provider";
import { draftStatusWindow, GAME_LIMITS, gamePrompt, gameStatusWindow } from "@/lib/game";
import { reviewText } from "@/lib/review";
import {
  activeStatusWindow, currentStatusWindow, initialStatusWindow, readStatusWindow,
  STATUS_WINDOW_LIMITS, statusWindowDisplay, withStatusWindowOpening,
} from "@/lib/status-window";
import { changedFields, checkDraft, draftFromCharacter, draftFromUnknown, emptyDraft, emptyScenario, type CharacterDraft } from "./character";
import { emptyGame, gameSchema, type GameConfig } from "./game";

const game: GameConfig = {
  ...emptyGame(),
  goal: "{{user}}가 막차를 출발시킨다.",
  rules: "매시간 새로운 단서를 공개한다.",
  enemy: { name: "그림자", condition: "불이 꺼질 때", traits: "빛을 두려워한다." },
  shop: { currency: "동전", initial: 50, location: "분실물 센터" },
  items: [{ name: "손전등", initial: 1, hint: "어둠 속에서 불을 밝힌다.", price: 10 }],
  quest: { condition: "열쇠를 찾는다.", reward: "경험치 100을 얻는다." },
};

function fullDraft(config: GameConfig = game): CharacterDraft {
  const base = emptyDraft();
  return {
    ...base,
    name: "마지막 역",
    description: "기차역 탐색 게임",
    systemTemplate: "simulation",
    systemPrompt: "사라진 기관사를 찾아야 한다.",
    images: [{ id: "img0", url: "/files/a.png", emotion: "표지", code: "cover" }],
    scenarios: [{ ...emptyScenario("기본 설정"), id: "s0", situation: "열차가 멈춘다.", firstMessage: "여보세요?" }],
    visibility: "public",
    categoryId: "mystery",
    tags: ["모험"],
    recommendedModel: "deepseek-v4-flash",
    chatSettings: { ...base.chatSettings, game: config },
  };
}

describe("채팅 게임 제작과 저장", () => {
  it("목표 미작성 상태와 형태가 오래된 작품은 그대로 열리며 게임은 시뮬레이션으로 통일한다", () => {
    assert.deepEqual(storedChatSettings({}), {});
    assert.equal(checkDraft(fullDraft(emptyGame()), { publish: true }).ok, true);
    const checked = checkDraft({ ...fullDraft(), systemTemplate: "roleplay" }, { publish: true });
    assert.ok(checked.ok);
    assert.equal(checked.data.systemTemplate, "simulation");
    assert.equal(gameSchema.safeParse({ ...game, xpPerLevel: 0 }).success, false);
  });

  it("쓸 수 없는 이름, 수치 한도, 중복 및 수동 상태창과의 충돌은 화면과 서버에서 함께 막는다", () => {
    for (const invalid of [
      { ...game, xpPerLevel: 1.5 },
      { ...game, stats: [{ ...game.stats[0], initial: 101 }] },
      { ...game, items: [{ ...game.items[0], initial: -1 }] },
      { ...game, items: [{ ...game.items[0], price: GAME_LIMITS.money + 1 }] },
      ...["체_력", "경험치", "동 전", "퀘스트", "가방\""].map(name => ({ ...game, items: [{ ...game.items[0], name }] })),
      { ...game, goal: "a".repeat(GAME_LIMITS.goal + 1) },
      { ...game, items: Array(GAME_LIMITS.items + 1).fill(game.items[0]) },
    ]) {
      const result = checkDraft(fullDraft(invalid), { publish: false });
      assert.ok(!result.ok);
      assert.equal(result.field, "game");
      assert.equal(result.tab, "details");
    }
    const both = fullDraft();
    both.chatSettings.statusWindow = { enabled: true, fields: [{ id: "a", label: "시간" }] };
    assert.equal(checkDraft(both, { publish: false }).ok, false);
  });

  it("작성 중에는 빈 항목을 저장할 수 있고 등록 시에는 미완료 항목을 안내한다", () => {
    const draft = fullDraft({ ...game, items: [{ name: "", initial: 0, hint: "" }], quest: { condition: "", reward: "" } });
    assert.ok(checkDraft(draft, { publish: false }).ok);
    const checked = checkDraft(draft, { publish: true });
    assert.ok(!checked.ok);
    assert.equal(checked.problems.length, 3);
    assert.ok(checked.problems.every(p => p.field === "game"));
  });

  it("상태창은 읽기용으로만 저장하고 편집·임시 복원·변경 이력에서는 게임 설정 한 벌만 다룬다", () => {
    const draft = fullDraft();
    const saved = {
      ...draft,
      images: storedImages(draft.images),
      scenarios: storedScenarios(draft.scenarios, draft.details),
      chatSettings: storedChatSettings(draft.chatSettings),
    };
    assert.deepEqual(saved.chatSettings.statusWindow, draftStatusWindow(draft.chatSettings));
    for (const loaded of [draftFromCharacter(saved), draftFromUnknown(saved), draftFromUnknown(draft)]) {
      assert.deepEqual(loaded.chatSettings.game, game);
      assert.equal(loaded.chatSettings.statusWindow, undefined);
      assert.ok(checkDraft(loaded, { publish: true }).ok);
      assert.deepEqual(changedFields(comparableDraft(draft), comparableDraft(loaded)), []);
    }
    assert.deepEqual(changedFields(comparableDraft(draft), comparableDraft(fullDraft({ ...game, rules: "규칙 수정" }))), ["game"]);
  });

  it("최대 구성도 상태창에 모두 들어가며 비공개 설정은 심사와 프롬프트에만 보낸다", () => {
    const full = { ...game,
      stats: Array.from({ length: GAME_LIMITS.stats }, (_, i) => ({ ...game.stats[0], name: "능력치" + i })),
      items: Array.from({ length: GAME_LIMITS.items }, (_, i) => ({ ...game.items[0], name: "아이템" + i })),
    };
    assert.ok(gameSchema.safeParse(full).success);
    assert.equal(activeStatusWindow(gameStatusWindow(full))?.fields.length, STATUS_WINDOW_LIMITS.fields);
    const statusWindow = gameStatusWindow(game);
    const draft = fullDraft();
    const review = reviewText({ ...draft, creatorComment: "", chatSettings: storedChatSettings(draft.chatSettings) });
    const publicData = JSON.stringify(statusWindowDisplay(statusWindow));
    for (const text of [game.goal, game.rules, game.enemy!.traits, game.shop!.location, game.quest!.condition, game.quest!.reward, game.items[0].hint]) {
      assert.ok(review.includes(text), text);
      assert.ok(!publicData.includes(text), text);
    }
  });
});

describe("게임 진행", () => {
  const statusWindow = gameStatusWindow(game);
  const panel = activeStatusWindow(statusWindow)!;
  const first = '<hud 레벨="88" 경험치="225" 체력="60" 손전등="0" 동전="40" 퀘스트="1"/>';
  const second = '<hud 레벨="1" 경험치="잘못됨" 체력="110" 손전등="-1" 동전="30"/>';
  it("거래 도중 태그가 잘리면 미완성 변경 전체를 버리고 직전 상태를 유지한다", () => {
    const stopped = '구입 중\n<hud 경험치="500" 체력="20" 손전등="1" 동전="';
    assert.equal(readStatusWindow(stopped, panel), undefined);
    assert.deepEqual(currentStatusWindow(panel, [first, stopped]), currentStatusWindow(panel, [first]));
    const turns = withFormatReminder([
      { role: "assistant", content: first }, { role: "assistant", content: stopped }, { role: "user", content: "다음" },
    ], [], { statusWindow });
    assert.equal(turns[1].content, '구입 중\n<hud 레벨="3" 경험치="225" 체력="60" 손전등="0" 동전="40" 퀘스트="1"/>');
  });

  it("긴 미리보기는 답변 끝 게임 수치만 보존하고 사용자 글과 일반 작품은 기존 한도를 따른다", () => {
    const parts = [{ type: "text", text: "가".repeat(4300) }, { type: "text", text: first }];
    const input = [{ role: "assistant" as const, parts }, { role: "user" as const, parts }];
    const [reply, user] = previewTurns(input, statusWindow);
    assert.equal(reply.content.length, 4000);
    assert.deepEqual(readStatusWindow(reply.content, panel), readStatusWindow(first, panel));
    assert.equal(user.content, "가".repeat(4000));
    assert.equal(previewTurns(input)[0].content, user.content);
  });

  it("잘못된 값과 중단된 응답은 이전 값을 이어가고 수량과 능력치를 제한하며 레벨을 재계산한다", () => {
    assert.deepEqual(initialStatusWindow(panel), { gameLevel: "1", gameXp: "0", gameStat0: "100", gameItem0: "1", gameMoney: "50", gameQuest: "0" });
    assert.deepEqual(readStatusWindow(second, panel), { gameStat0: "100", gameItem0: "0", gameMoney: "30" });
    assert.deepEqual(currentStatusWindow(panel, [first, second, "중단됨"]), {
      gameLevel: "3", gameXp: "225", gameStat0: "100", gameItem0: "0", gameMoney: "30", gameQuest: "1",
    });
    assert.equal(currentStatusWindow(panel, [first]).gameStat0, "60");
    assert.equal(currentStatusWindow(panel, []).gameQuest, "0");
  });

  it("다음 턴에는 선택한 갈래의 보정된 상태만 보내고 사용자 입력과 저장된 원문은 바꾸지 않는다", () => {
    const turns: PromptTurn[] = [
      { role: "assistant", content: first },
      { role: "user", content: '요청 <hud 동전="999"/>' },
      { role: "assistant", content: second },
      { role: "user", content: "다음" },
    ];
    for (const placement of ["user", "system"] as const) {
      const prepared = withFormatReminder(turns, [], { statusWindow, placement });
      assert.equal(prepared[1].content, turns[1].content);
      assert.ok(prepared[2].content.includes('<hud 레벨="3" 경험치="225" 체력="100" 손전등="0" 동전="30" 퀘스트="1"/>'));
      assert.equal(turns[2].content, second);
    }
  });

  it("저장된 작품과 테스트가 같은 목표·수치·상점·적·퀘스트 규칙을 쓴다", () => {
    const draft = fullDraft();
    const preview = previewSetup(draft, 0, { user: "가온", char: draft.name });
    const params = { statusWindow, persona: { name: "가온", description: "" }, adultLevel: null };
    const expected = buildSystemPrompt({ ...params, character: { ...draft, chatSettings: storedChatSettings(draft.chatSettings) } });
    assert.equal(buildSystemPrompt({ ...params, character: preview.character }), expected);
    for (const part of ["가온이 막차", "손전등 한 개의 가격: 10 동전", "그림자", "퀘스트", '레벨="…" 경험치="…"']) {
      assert.ok(expected.includes(part), part);
    }
    assert.doesNotMatch(gamePrompt(game, text => text, false), /상태창|<hud/);
  });

  it("로컬 모의 스트림에서 시작 상태와 새 경험치가 함께 유지된다", async () => {
    delete process.env.VENICE_API_KEY;
    process.env.MOCK_CHUNK_DELAY_MS = "1";
    const instructions = buildSystemPrompt({ character: fullDraft(), statusWindow, adultLevel: null });
    const result = streamText({
      model: languageModel("game-test"),
      instructions,
      messages: withFormatReminder([
        { role: "assistant", content: withStatusWindowOpening("첫 장면", statusWindow) },
        { role: "user", content: "탐색한다." },
      ], [], { statusWindow }),
    });
    const values = readStatusWindow(await result.text, panel);
    assert.equal(values?.gameXp, "25");
    assert.equal(values?.gameItem0, "1");
  });
});

it("게임 답변만 거래와 퀘스트를 이번 판정에 반영하도록 알리고 일반 대화의 행동 보호를 유지한다", () => {
  const request: PromptTurn[] = [{ role: "user", content: "회복약을 사겠습니다." }];
  const regular = withFormatReminder(request, [], { protectPlayerTurn: true });
  const rules = withFormatReminder(request, [], { protectPlayerTurn: true, statusWindow: gameStatusWindow(game) });
  assert.match(regular[0].content, /사용자의 위치/);
  assert.doesNotMatch(regular[0].content, /수량 증가/);
  assert.match(rules[0].content, /수량 증가/);
  assert.match(rules[0].content, /최초 보상/);
  assert.match(rules[0].content, /대신 결정하지 않는다/);
});
