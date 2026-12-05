import assert from "node:assert/strict";
import { describe, test } from "node:test";
import type { CastMember, KeywordBook } from "@/db/schema";
import { buildSystemPrompt, buildTurnContext, selectLorebook, type PromptCharacter, type PromptInput, type PromptTurn } from "@/lib/ai/prompt";
import { lorebookExtraCost } from "@/lib/chat/pricing";
import { previewLorebookLimit, roomLorebookLimit, selectTurnSettings } from "@/lib/chat/turn-selection";
import { LOREBOOK_EXTRA_COST, LOREBOOK_FREE_ENTRIES } from "@/lib/config";
import { reviewText } from "@/lib/review";
import { lorebookEntryCount, WORLD_LORE_PREFIX, withWorldLorebook, worldSection, type PromptWorld } from "./prompt";

/*
 * 세계관을 프롬프트에 넣는 규칙: 절 위치, 연결하지 않은 작품은 글자 그대로, 로어북 합치는 순서와 적용 개수·추가 차감.
 * 연결하지 않은 작품 전체의 기준 스냅숏은 lib/ai/prompt-baseline.test.ts.
 */

const character: PromptCharacter = {
  name: "서하",
  description: "{{user}}의 오랜 친구",
  systemPrompt: "{{char}}는 조용하지만 다정하다.",
  systemTemplate: "default",
  details: {},
  images: [],
  keywordBooks: [],
};

const world: PromptWorld = {
  name: "아스테리아  대륙",
  prompt: "  마법이 금지된 대륙. {{char}}는 왕립 도서관 소속이고 {{user}}는 이방인이다.  ",
  keywordBooks: [],
};

const base: PromptInput = { character, persona: { name: "민준", description: "" }, replyChars: 1500, adultLevel: null };

const castMember = (id: string, name: string): CastMember => ({
  id,
  name,
  aliases: [],
  keywords: [],
  role: `${name}의 역할`,
  profile: `${name}의 설정`,
  speech: "",
  relations: "",
});
const castMembers = [castMember("c1", "민재"), castMember("c2", "서윤")];

/** 프롬프트의 절 제목(# ...)을 순서대로 */
const headings = (prompt: string) => prompt.split("\n\n").filter((s) => s.startsWith("# ")).map((s) => s.split("\n")[0]);

describe("세계관 절", () => {
  test("플랫폼 규칙 다음, 캐릭터 정보 절 바로 앞에 들어가고 이름·자리 표시를 채운다", () => {
    const prompt = buildSystemPrompt({ ...base, world });
    const list = headings(prompt);
    const at = list.indexOf("# 세계관 · 아스테리아 대륙");
    assert.equal(at, 1, "플랫폼 규칙 바로 다음");
    assert.equal(list[0], "# 플랫폼 규칙 (가장 우선)");
    assert.equal(list[at + 1], "# 캐릭터 정보");
    assert.ok(prompt.includes("# 세계관 · 아스테리아 대륙\n마법이 금지된 대륙. 서하는 왕립 도서관 소속이고 민준은 이방인이다.\n\n# 캐릭터 정보"));
  });

  test("커스텀·시뮬레이션 템플릿에서도 제작자 글 바로 앞이다", () => {
    for (const systemTemplate of ["custom", "custom_plus"] as const) {
      const list = headings(buildSystemPrompt({ ...base, character: { ...character, systemTemplate }, world }));
      assert.equal(list[list.indexOf("# 세계관 · 아스테리아 대륙") + 1], "# 제작자 프롬프트", systemTemplate);
    }
    for (const systemTemplate of ["roleplay", "simulation"] as const) {
      const list = headings(buildSystemPrompt({ ...base, character: { ...character, systemTemplate }, world }));
      assert.equal(list[list.indexOf("# 세계관 · 아스테리아 대륙") + 1], "# 캐릭터 정보", systemTemplate);
    }
  });

  test("세계관을 넣어도 나머지 절은 그대로다: 세계관 절만 빼면 연결하지 않은 프롬프트와 같다", () => {
    const plain = buildSystemPrompt(base);
    const linked = buildSystemPrompt({ ...base, world });
    const sections = linked.split("\n\n");
    assert.equal(sections.filter((s) => s.startsWith("# 세계관")).length, 1);
    assert.equal(sections.filter((s) => !s.startsWith("# 세계관")).join("\n\n"), plain);
  });

  test("연결하지 않았거나 설정 글이 빈 세계관은 프롬프트를 글자 하나도 바꾸지 않는다", () => {
    const plain = buildSystemPrompt(base);
    assert.equal(buildSystemPrompt({ ...base, world: null }), plain);
    assert.equal(buildSystemPrompt({ ...base, world: undefined }), plain);
    // 로어북만 쓰는 세계관: 절을 만들지 않는다.
    assert.equal(buildSystemPrompt({ ...base, world: { name: "로어북 전용", prompt: " \n " } }), plain);
    assert.equal(worldSection(null, (t) => t), "");
    assert.equal(worldSection({ name: "이름", prompt: "" }, (t) => t), "");
  });

  test("인물 카드가 있는 작품은 세계관 → 캐릭터 설정 → 등장인물 목록 순서다", () => {
    const withCast = { ...character, cast: castMembers };
    const list = headings(buildSystemPrompt({ ...base, character: withCast, world }));
    const at = (prefix: string) => list.findIndex((h) => h.startsWith(prefix));
    assert.equal(list[at("# 세계관")], "# 세계관 · 아스테리아 대륙");
    assert.equal(at("# 캐릭터 정보"), at("# 세계관") + 1);
    assert.ok(at("# 등장인물 목록") > at("# 캐릭터 정보"));
    // 세계관 절만 빼면 세계관을 연결하지 않은 같은 작품의 프롬프트와 글자 그대로 같다(등장인물 목록 포함).
    const prompt = buildSystemPrompt({ ...base, character: withCast, world });
    const plain = buildSystemPrompt({ ...base, character: withCast });
    assert.equal(prompt.split("\n\n").filter((section) => !section.startsWith("# 세계관")).join("\n\n"), plain);
  });

  test("이름이 비면 제목만 쓴다", () => {
    assert.equal(worldSection({ name: "  ", prompt: "본문" }, (t) => t), "# 세계관\n본문");
  });
});

const own: KeywordBook[] = [
  { id: "o1", title: "카페", keywords: ["카페"], content: "작품: 학교 앞 카페" },
  { id: "o2", title: "우산", keywords: ["우산"], content: "작품: 검은 장우산" },
  { id: "o3", keywords: ["도서관"], content: "작품: 3층 열람실" },
];
const shared: KeywordBook[] = [
  { id: "w1", title: "왕국", keywords: ["왕국"], content: "세계관: 아스테리아 왕국" },
  { id: "w2", keywords: ["마법"], content: "세계관: 마법은 금지" },
  { id: "w3", title: "도서관", keywords: ["도서관"], content: "세계관: 왕립 도서관" },
  { id: "w4", title: "빈 항목", keywords: ["왕국"], content: "  " },
];
const lore = { name: "아스테리아", prompt: "", keywordBooks: shared } satisfies PromptWorld;

const history: PromptTurn[] = [
  { role: "assistant", content: "왕국의 도서관에서 우산을 든 채 마법을 떠올린다." },
  { role: "user", content: "카페에 가자. 그 왕국 이야기 더 해 줘." },
];

describe("세계관 로어북", () => {
  test("작품 로어북 뒤에 세계관 로어북을 잇고, 세계관이 없으면 작품 목록 그대로다", () => {
    assert.equal(withWorldLorebook(own, null), own, "같은 배열 그대로");
    assert.equal(withWorldLorebook(own, undefined), own);
    assert.equal(withWorldLorebook(own, { keywordBooks: [] }), own);
    const merged = withWorldLorebook(own, lore);
    assert.deepEqual(merged.map((b) => b.id), ["o1", "o2", "o3", "w1", "w2", "w3", "w4"]);
    // 작품 항목은 건드리지 않고, 세계관 항목의 제목에만 구분 머리말을 붙인다(제목은 AI에 보내지 않는다).
    assert.deepEqual(merged.slice(0, 3), own);
    assert.deepEqual(merged.slice(3).map((b) => b.title), ["세계관 · 왕국", "세계관 · 로어북 2", "세계관 · 도서관", "세계관 · 빈 항목"]);
    assert.ok(merged.slice(3).every((b) => b.title?.startsWith(WORLD_LORE_PREFIX)));
    assert.deepEqual(merged.slice(3).map((b) => [b.keywords, b.content]), shared.map((b) => [b.keywords, b.content]));
    assert.equal(shared[0].title, "왕국", "저장된 세계관 로어북은 바꾸지 않는다");
  });

  test("같은 규칙으로 고르고 작품 항목이 먼저다. 적용 개수를 넘으면 세계관 항목이 먼저 밀린다", () => {
    const merged = withWorldLorebook(own, lore);
    const all = selectLorebook(merged, history, 15);
    assert.deepEqual(all.applied.map((b) => b.id), ["o1", "o2", "o3", "w1", "w2", "w3"], "빈 내용 항목은 고르지 않는다");
    const limited = selectLorebook(merged, history, 4);
    assert.deepEqual(limited.applied.map((b) => b.id), ["o1", "o2", "o3", "w1"]);
    assert.deepEqual(
      limited.trace.map((t) => [t.title, t.applied]),
      [["카페", true], ["우산", true], ["로어북 3", true], ["세계관 · 왕국", true], ["세계관 · 로어북 2", false], ["세계관 · 도서관", false]],
    );
  });

  test("이번 사용자 메시지의 키워드 우선은 작품·세계관 항목을 가리지 않는다", () => {
    const merged = withWorldLorebook(own, lore);
    const { applied } = selectLorebook(merged, history, 3, true);
    // 마지막 사용자 메시지에 나온 '카페'(작품)·'왕국'(세계관)이 먼저, 나머지는 목록 순서.
    assert.deepEqual(applied.map((b) => b.id), ["o1", "w1", "o2"]);
  });

  test("세계관 항목도 적용 개수와 추가 차감에 함께 센다", () => {
    const many: KeywordBook[] = Array.from({ length: 4 }, (_, i) => ({ id: `o${i}`, keywords: ["왕국"], content: `작품 ${i}` }));
    const worldMany: KeywordBook[] = Array.from({ length: 6 }, (_, i) => ({ id: `w${i}`, keywords: ["왕국"], content: `세계관 ${i}` }));
    const merged = withWorldLorebook(many, { keywordBooks: worldMany });
    const free = selectLorebook(merged, history, LOREBOOK_FREE_ENTRIES);
    assert.equal(free.applied.length, LOREBOOK_FREE_ENTRIES);
    assert.equal(lorebookExtraCost(free.applied.length), 0);
    assert.deepEqual(free.applied.map((b) => b.id), ["o0", "o1", "o2", "o3", "w0"]);
    const extended = selectLorebook(merged, history, 8);
    assert.equal(extended.applied.length, 8, "작품 4개 + 세계관 4개");
    assert.equal(lorebookExtraCost(extended.applied.length), 3 * LOREBOOK_EXTRA_COST);
    // 작품 로어북만 있을 때는 4개라 추가 차감이 없다: 세계관을 연결해 늘어난 항목만큼 차감이 생긴다.
    assert.equal(lorebookExtraCost(selectLorebook(many, history, 8).applied.length), 0);
  });

  test("턴 문맥에는 고른 항목의 내용만 들어가고 세계관 머리말·제목은 들어가지 않는다", () => {
    const merged = withWorldLorebook(own, lore);
    const { applied } = selectLorebook(merged, history, 15);
    const context = buildTurnContext({ keywordBooks: merged, names: { user: "민준", char: "서하" }, history, appliedLore: applied });
    assert.equal(
      context,
      "# 관련 설정 (로어북)\n- 작품: 학교 앞 카페\n- 작품: 검은 장우산\n- 작품: 3층 열람실\n- 세계관: 아스테리아 왕국\n- 세계관: 마법은 금지\n- 세계관: 왕립 도서관",
    );
    assert.ok(!context.includes(WORLD_LORE_PREFIX));
    // 세계관이 없으면 작품 로어북만으로 만든 문맥과 같다.
    assert.equal(
      buildTurnContext({ keywordBooks: withWorldLorebook(own, null), names: { user: "민준", char: "서하" }, history }),
      buildTurnContext({ keywordBooks: own, names: { user: "민준", char: "서하" }, history }),
    );
  });

  test("본 채팅·채팅 테스트 공용 진입점(selectTurnSettings)이 세계관 로어북을 잇는다. 인물 카드는 적용 개수에 세지 않는다", () => {
    const turn = { history, fromStart: false, mainName: "서하" };
    const settings = selectTurnSettings({ ...turn, keywordBooks: own, world: lore, cast: castMembers, lorebookLimit: 15 });
    assert.deepEqual(settings.keywordBooks, withWorldLorebook(own, lore));
    assert.deepEqual(settings.appliedLore.map((b) => b.id), ["o1", "o2", "o3", "w1", "w2", "w3"]);
    assert.equal(settings.lorebookApplied, 6, "작품 3개 + 세계관 3개");
    assert.equal(lorebookExtraCost(settings.lorebookApplied), LOREBOOK_EXTRA_COST);
    assert.deepEqual(
      settings.loreTrace.filter((t) => t.title.startsWith(WORLD_LORE_PREFIX)).map((t) => t.title),
      ["세계관 · 왕국", "세계관 · 로어북 2", "세계관 · 도서관"],
    );

    // 인물 카드가 있든 없든 로어북 선택은 같다.
    const withoutCast = selectTurnSettings({ ...turn, keywordBooks: own, world: lore, cast: null, lorebookLimit: 15 });
    assert.deepEqual(withoutCast.appliedLore, settings.appliedLore);
    assert.equal(withoutCast.lorebookApplied, settings.lorebookApplied);

    // 세계관이 없으면 세계관 기능 전과 같은 선택이고, 작품 로어북 배열을 그대로 쓴다.
    const plain = selectTurnSettings({ ...turn, keywordBooks: own, cast: castMembers, lorebookLimit: 15 });
    assert.equal(plain.keywordBooks, own);
    assert.deepEqual(plain.appliedLore, selectLorebook(own, history, 15).applied);
    assert.deepEqual(selectTurnSettings({ ...turn, keywordBooks: own, world: null, cast: castMembers, lorebookLimit: 15 }), plain);

    // 본 채팅은 방에서 고른 개수, 채팅 테스트는 제작자 상한까지: 어느 쪽이든 넘치면 세계관 항목이 먼저 밀린다.
    const room = selectTurnSettings({ ...turn, keywordBooks: own, world: lore, lorebookLimit: roomLorebookLimit(4, 10) });
    assert.deepEqual(room.appliedLore.map((b) => b.id), ["o1", "o2", "o3", "w1"]);
    const preview = selectTurnSettings({ ...turn, keywordBooks: own, world: lore, lorebookLimit: previewLorebookLimit(undefined) });
    assert.equal(preview.lorebookApplied, LOREBOOK_FREE_ENTRIES);
    assert.deepEqual(preview.appliedLore.map((b) => b.id), ["o1", "o2", "o3", "w1", "w2"]);
  });

  test("대화 화면에 보여 주는 로어북 수는 내용이 있는 항목만, 세계관을 더해 센다", () => {
    assert.equal(lorebookEntryCount(own, null), 3);
    assert.equal(lorebookEntryCount(own, lore), 6);
    assert.equal(lorebookEntryCount([], lore), 3);
  });
});

describe("등록 심사 글", () => {
  const target = {
    name: "서하",
    description: "소개",
    systemPrompt: "작품 프롬프트",
    details: {},
    scenarios: [],
    keywordBooks: own,
    creatorComment: "",
    isAdult: false,
    chatSettings: {},
  };

  test("연결한 세계관의 설정 글과 로어북을 함께 심사한다", () => {
    const text = reviewText({ ...target, world: { name: "아스테리아", prompt: "마법이 금지된 대륙", keywordBooks: shared } });
    assert.ok(text.includes("[shared world setting: 아스테리아]\n마법이 금지된 대륙\n\n[character prompt]\n작품 프롬프트"));
    assert.ok(text.includes("[shared world lorebook: 아스테리아]\n#1 왕국 [왕국]\n세계관: 아스테리아 왕국"));
    assert.ok(text.indexOf("[lorebook]") < text.indexOf("[shared world lorebook"));
  });

  test("세계관이 없으면 심사 글이 그대로다", () => {
    assert.equal(reviewText({ ...target, world: null }), reviewText(target));
    assert.ok(!reviewText(target).includes("shared world"));
  });
});
