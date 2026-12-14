import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { CastMember, KeywordBook } from "@/db/schema";
import { buildTurnContext } from "@/lib/ai/prompt";
import { messageCost } from "@/lib/chat/pricing";
import { previewLorebookLimit, roomLorebookLimit, selectTurnSettings } from "@/lib/chat/turn-selection";
import { CAST_TURN_MAX_CARDS, LOREBOOK_EXTRA_COST, LOREBOOK_FREE_ENTRIES, LOREBOOK_MAX_LIMIT } from "@/lib/config";

const member = (id: string, name: string): CastMember => ({
  id,
  name,
  aliases: [],
  keywords: [],
  role: `${name}의 역할`,
  profile: `${name}의 설정`,
  speech: "",
  relations: "",
});
const cast = ["민재", "서윤", "도현", "하린", "지호", "유나"].map((name, i) => member(`c${i}`, name));
const books = (n: number): KeywordBook[] => Array.from({ length: n }, (_, i) => ({ id: `k${i}`, keywords: [`장소${i}`], content: `장소${i} 설정` }));
/** 인물 6명이 모두 장면에 있고(상태 태그·본문), 사용자가 로어북 키워드 n개를 말한 대화 */
const history = (keywords: number) => [
  { role: "assistant" as const, content: `<status date="" location="" emotion="" cast="${cast.map((m) => m.name).join(",")}"/>\n*${cast.map((m) => m.name).join(", ")} 여섯 명이 모두 모였다.*` },
  { role: "user" as const, content: `${cast.map((m) => m.name).join(" ")} ${Array.from({ length: keywords }, (_, i) => `장소${i}`).join(" ")}` },
];
const model = { id: "gemini-3-8-flash", cost: 60, tier: "standard" };
const price = (lorebookApplied: number) =>
  messageCost({ model, multiplier: 1, thinking: "low", unlimitedPass: false, noteExtended: false, memoryChunks: 0, lorebookApplied });
const base = { mainName: "청운고 학생회", fromStart: false };

describe("턴 설정 고르기 (본 채팅·채팅 테스트 공용)", () => {
  it("인물 6명이 장면에 있어도 로어북 적용 개수와 추가 차감은 0이다", () => {
    const settings = selectTurnSettings({ ...base, keywordBooks: [], cast, history: history(0), lorebookLimit: LOREBOOK_MAX_LIMIT });
    assert.equal(settings.castTrace.filter((t) => t.reason).length, 6);
    assert.equal(settings.castLoaded.length, CAST_TURN_MAX_CARDS);
    assert.equal(settings.lorebookApplied, 0);
    assert.equal(price(settings.lorebookApplied).lorebook, 0);
    assert.equal(price(settings.lorebookApplied).total, model.cost);
  });

  it("인물 카드가 있든 없든 로어북 적용 개수·차감액·적용 항목이 같다", () => {
    for (const lore of [3, LOREBOOK_FREE_ENTRIES, 7]) {
      const input = { ...base, keywordBooks: books(10), history: history(lore), lorebookLimit: LOREBOOK_MAX_LIMIT };
      const withCast = selectTurnSettings({ ...input, cast });
      const without = selectTurnSettings({ ...input, cast: [] });
      assert.equal(withCast.lorebookApplied, lore);
      assert.equal(withCast.lorebookApplied, without.lorebookApplied);
      assert.deepEqual(withCast.appliedLore, without.appliedLore);
      assert.deepEqual(withCast.loreTrace, without.loreTrace);
      assert.deepEqual(price(withCast.lorebookApplied), price(without.lorebookApplied));
      assert.equal(price(withCast.lorebookApplied).lorebook, Math.max(0, lore - LOREBOOK_FREE_ENTRIES) * LOREBOOK_EXTRA_COST);
    }
  });

  it("인물 카드가 없는 작품은 불러온 카드도 흔적도 없다", () => {
    const settings = selectTurnSettings({ ...base, keywordBooks: books(2), cast: null, history: history(2), lorebookLimit: 5 });
    assert.deepEqual(settings.castLoaded, []);
    assert.deepEqual(settings.castTrace, []);
    assert.deepEqual(settings.contextCards, []);
    assert.deepEqual(settings.systemCards, []);
  });

  it("불러온 카드는 배치 설정에 따라 턴 문맥이나 시스템 프롬프트 한쪽에만 간다", () => {
    const input = { ...base, keywordBooks: books(2), cast, history: history(2), lorebookLimit: 5 };
    const context = selectTurnSettings(input);
    assert.equal(context.castPlacement, "context");
    assert.deepEqual(context.contextCards.map((m) => m.name), context.castLoaded);
    assert.deepEqual(context.systemCards, []);
    const system = selectTurnSettings({ ...input, castPlacement: "system" });
    assert.deepEqual(system.systemCards.map((m) => m.name), system.castLoaded);
    assert.deepEqual(system.contextCards, []);
    // 턴 문맥에서 인물 카드는 로어북과 다른 절이다.
    const turn = buildTurnContext({ keywordBooks: [], names: { user: "지우", char: "청운고 학생회" }, history: [], appliedLore: context.appliedLore, castCards: context.contextCards });
    assert.ok(turn.indexOf("# 이번 장면 인물") < turn.indexOf("# 관련 설정 (로어북)"));
    assert.equal(turn.match(/^- 장소\d 설정$/gm)?.length, 2);
  });

  it("시작 설정의 등장인물과 저장된 장면 인물을 그대로 넘긴다", () => {
    const opening = selectTurnSettings({
      ...base,
      keywordBooks: [],
      cast,
      history: [{ role: "user", content: "안녕" }],
      lorebookLimit: 5,
      fromStart: true,
      scenario: { castIds: ["c4"], firstSpeakerId: "c5" },
    });
    assert.deepEqual(opening.castLoaded, ["지호", "유나"]);
    const scene = selectTurnSettings({ ...base, keywordBooks: [], cast, history: [{ role: "assistant", content: "*고개를 든다.*" }, { role: "user", content: "응" }], lorebookLimit: 5, sceneCast: ["하린"] });
    assert.deepEqual(scene.castLoaded, ["하린"]);
  });

  it("로어북 적용 개수: 본 채팅은 방 값을 제작자 상한 안으로, 채팅 테스트는 제작자 상한까지", () => {
    assert.equal(roomLorebookLimit(5), 5);
    assert.equal(roomLorebookLimit(12, 8), 8);
    assert.equal(roomLorebookLimit(99), LOREBOOK_MAX_LIMIT);
    assert.equal(previewLorebookLimit(), LOREBOOK_FREE_ENTRIES);
    assert.equal(previewLorebookLimit(8), 8);
    assert.equal(previewLorebookLimit(99), LOREBOOK_MAX_LIMIT);
    assert.equal(previewLorebookLimit(1), LOREBOOK_FREE_ENTRIES);
  });
});
