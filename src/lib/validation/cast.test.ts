import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { CastMember, CharacterImage } from "@/db/schema";
import { comparableDraft, storedCast, storedImages, storedScenarios } from "@/app/(main)/character/stored-draft";
import { MAIN_CAST_ID } from "@/lib/cast-assets";
import { reviewText } from "@/lib/review";
import {
  CAST_ALIAS_MAX,
  CAST_ALIASES_MAX,
  CAST_CARD_MAX_CHARS,
  CAST_KEYWORD_MAX,
  CAST_KEYWORDS_MAX,
  CAST_MAX,
  CAST_ROLE_MAX,
  CHARACTER_NAME_MAX,
  CHARACTER_PROMPT_MAX,
} from "@/lib/config";
import { castOverlapNotes, castProblems, isEmptyCastMember, type CastDraftMember } from "@/lib/validation/cast";
import {
  changedFields,
  checkDraft,
  draftFromCharacter,
  draftFromUnknown,
  emptyCastMember,
  emptyDraft,
  emptyScenario,
  publishRequirements,
  pruneDraft,
  withFreshIds,
  type CharacterDraft,
  type DraftCastMember,
} from "@/lib/validation/character";

const member = (id: string, name: string, extra: Partial<DraftCastMember> = {}): DraftCastMember => ({
  ...emptyCastMember(),
  id,
  name,
  ...extra,
});

function fullDraft(over: Partial<CharacterDraft> = {}): CharacterDraft {
  return {
    ...emptyDraft(),
    name: "청운고 학생회",
    description: "학생회 이야기",
    systemTemplate: "simulation",
    systemPrompt: "청운고는 바닷가 언덕에 있다.",
    images: [
      { id: "img0", url: "/files/a.png", emotion: "표지", code: "cover" },
      { id: "img1", url: "/files/b.png", emotion: "민재", code: "minjae" },
    ],
    scenarios: [{ ...emptyScenario("기본 설정"), id: "s0", situation: "학생회실.", firstMessage: '"왔어?"' }],
    visibility: "public",
    categoryId: "romance",
    tags: ["학원"],
    recommendedModel: "deepseek-v4-flash",
    ...over,
  };
}

const messages = (cast: DraftCastMember[], mainName = "청운고 학생회") => castProblems(cast, mainName).map((p) => [p.index, p.field, p.message]);
const saveProblems = (draft: CharacterDraft) => {
  const checked = checkDraft(draft, { publish: false });
  return checked.ok ? [] : checked.problems;
};

describe("인물 카드 한도", () => {
  it(`인물 ${CAST_MAX}명·이름 ${CHARACTER_NAME_MAX}자·별명 ${CAST_ALIASES_MAX}개×${CAST_ALIAS_MAX}자·키워드 ${CAST_KEYWORDS_MAX}개×${CAST_KEYWORD_MAX}자·역할 ${CAST_ROLE_MAX}자·카드 ${CAST_CARD_MAX_CHARS}자`, () => {
    assert.deepEqual([CAST_MAX, CAST_ALIASES_MAX, CAST_ALIAS_MAX, CAST_KEYWORDS_MAX, CAST_KEYWORD_MAX, CAST_ROLE_MAX, CAST_CARD_MAX_CHARS], [20, 3, 15, 5, 15, 60, 3000]);
    const ok = member("a", "가".repeat(CHARACTER_NAME_MAX), {
      aliases: ["가".repeat(CAST_ALIAS_MAX), "나", "다"],
      keywords: ["가".repeat(CAST_KEYWORD_MAX), "ㄴ", "ㄷ", "ㄹ", "ㅁ"],
      role: "가".repeat(CAST_ROLE_MAX),
      profile: "가".repeat(1000),
      speech: "나".repeat(1000),
      relations: "다".repeat(1000),
    });
    assert.deepEqual(messages([ok]), []);
    assert.equal(checkDraft(fullDraft({ cast: [ok] }), { publish: true }).ok, true);
  });

  it("한도를 넘으면 어느 칸인지와 함께 한국어로 알린다", () => {
    assert.deepEqual(messages([member("a", "가".repeat(CHARACTER_NAME_MAX + 1))]), [[0, "name", "인물 이름은 20자를 초과할 수 없습니다."]]);
    assert.deepEqual(messages([member("a", "민재", { aliases: ["가", "나", "다", "라"] })]), [[0, "aliases", "별명은 최대 3개까지 추가할 수 있어요."]]);
    assert.deepEqual(messages([member("a", "민재", { aliases: ["가".repeat(CAST_ALIAS_MAX + 1)] })]), [[0, "aliases", "별명은 15자를 초과할 수 없습니다."]]);
    assert.deepEqual(messages([member("a", "민재", { keywords: ["1", "2", "3", "4", "5", "6"] })]), [[0, "keywords", "키워드는 최대 5개까지 추가할 수 있어요."]]);
    assert.deepEqual(messages([member("a", "민재", { keywords: ["가".repeat(CAST_KEYWORD_MAX + 1)] })]), [[0, "keywords", "키워드는 15자를 초과할 수 없습니다."]]);
    assert.deepEqual(messages([member("a", "민재", { role: "가".repeat(CAST_ROLE_MAX + 1) })]), [[0, "role", "한 줄 역할은 60자를 초과할 수 없습니다."]]);
    assert.deepEqual(messages([member("a", "민재", { profile: "가".repeat(2000), speech: "나".repeat(600), relations: "다".repeat(401) })]), [
      [0, "profile", "인물 설정·말투·관계와 호칭은 합쳐서 3,000자까지 쓸 수 있어요. (지금 3,001자)"],
    ]);
    const overLimit = Array.from({ length: CAST_MAX + 1 }, (_, i) => member(`m${i}`, `인물${i}`));
    assert.deepEqual(messages(overLimit), [[CAST_MAX, "name", "등장인물은 최대 20명까지 만들 수 있어요."]]);
    assert.deepEqual(messages(overLimit.slice(0, CAST_MAX)), []);
  });

  it("인물 카드는 메인 프롬프트 한도와 따로 센다", () => {
    const cast = Array.from({ length: CAST_MAX }, (_, i) => member(`m${i}`, `인물${i}`, { profile: "가".repeat(CAST_CARD_MAX_CHARS) }));
    assert.equal(checkDraft(fullDraft({ systemPrompt: "가".repeat(CHARACTER_PROMPT_MAX), cast }), { publish: true }).ok, true);
  });
});

describe("인물 이름·별명 겹침", () => {
  it("이름이 없는 카드는 이름을 요구하고, 내용이 하나도 없는 카드는 건너뛴다", () => {
    assert.deepEqual(messages([member("a", "", { role: "학생회장" })]), [[0, "name", "인물 이름을 입력해 주세요."]]);
    assert.deepEqual(messages([member("a", ""), member("b", "민재")]), []);
    assert.equal(isEmptyCastMember(member("a", "")), true);
    assert.equal(isEmptyCastMember(member("a", "", { keywords: ["농구부"] })), false);
  });

  it("얼굴 이미지·항상 불러오기·별명·키워드만 정한 카드도 빈 카드가 아니다: 이름을 요구한다", () => {
    for (const extra of [{ imageId: "img1" }, { pinned: true }, { aliases: ["회장"] }, { keywords: ["농구부"] }] satisfies Partial<DraftCastMember>[]) {
      assert.equal(isEmptyCastMember(member("a", "", extra)), false, JSON.stringify(extra));
      assert.deepEqual(messages([member("a", "", extra)]), [[0, "name", "인물 이름을 입력해 주세요."]], JSON.stringify(extra));
    }
    // 끈 스위치와 빈 칩은 손댄 것이 아니다.
    assert.equal(isEmptyCastMember(member("a", "", { pinned: false, aliases: [" "], keywords: [""] })), true);
    // 지워진 에셋을 가리키는 얼굴 이미지는 고르지 않은 것으로 본다 (작품의 에셋 ID를 넘겼을 때).
    const images = new Set(["img1"]);
    assert.equal(isEmptyCastMember(member("a", "", { imageId: "gone" }), images), true);
    assert.equal(isEmptyCastMember(member("a", "", { imageId: "img1" }), images), false);
    assert.deepEqual(castProblems([member("a", "", { imageId: "gone" })], "", images), []);
  });

  it("이름은 대소문자·앞뒤 공백을 무시하고 겹치면 안 된다 (뒤 카드에 알린다)", () => {
    assert.deepEqual(messages([member("a", "Kai"), member("b", " kai ")]), [
      [1, "name", "'kai'은(는) 다른 인물의 이름·별명과 겹쳐요. 인물마다 다른 이름을 써 주세요."],
    ]);
    assert.deepEqual(messages([member("a", "민재", { aliases: ["회장"] }), member("b", "회장")]), [
      [1, "name", "'회장'은(는) 다른 인물의 이름·별명과 겹쳐요. 인물마다 다른 이름을 써 주세요."],
    ]);
  });

  it("별명은 다른 인물의 이름·별명, 자기 이름, 캐릭터 이름과 겹치면 안 된다", () => {
    assert.deepEqual(messages([member("a", "민재", { aliases: ["회장"] }), member("b", "서윤", { aliases: ["회장", "민재"] })]), [
      [1, "aliases", "별명 '회장'이(가) '민재'의 이름·별명과 겹쳐요."],
      [1, "aliases", "별명 '민재'이(가) '민재'의 이름·별명과 겹쳐요."],
    ]);
    assert.deepEqual(messages([member("a", "민재", { aliases: ["민재", "재", "재"] })]), [
      [0, "aliases", "별명 '민재'이(가) 이 인물의 이름·다른 별명과 같아요."],
      [0, "aliases", "별명 '재'이(가) 이 인물의 이름·다른 별명과 같아요."],
    ]);
    assert.deepEqual(messages([member("a", "서하"), member("b", "민재", { aliases: ["서하 선배", "도재윤"] })], "도재윤"), [
      [1, "aliases", "별명 '도재윤'이(가) 캐릭터 이름과 겹쳐요."],
    ]);
    assert.deepEqual(messages([member("a", "도재윤")], " 도재윤 "), [
      [0, "name", "캐릭터 이름과 같은 이름은 쓸 수 없어요. 캐릭터 본인은 인물 카드로 만들지 않아요."],
    ]);
  });

  it("상태 태그·화자 표시를 깨뜨리는 글자는 이름·별명에 쓸 수 없다", () => {
    for (const name of ['민"재', "민,재", "민@재", "민<재", "민\n재", "민;재", "민*재", "“민재”", "민”재"]) {
      assert.deepEqual(messages([member("a", name)]), [[0, "name", "인물 이름에 큰따옴표·쉼표·세미콜론(;)·@·*·<·>와 줄바꿈은 쓸 수 없어요."]], name);
    }
    for (const alias of ["회@장", "회;장", "*회장*", "“회장”"]) {
      assert.deepEqual(
        messages([member("a", "민재", { aliases: [alias] })]),
        [[0, "aliases", "별명에 큰따옴표·쉼표·세미콜론(;)·@·*·<·>와 줄바꿈은 쓸 수 없어요."]],
        alias,
      );
    }
    // 저장 검사에서도 막는다.
    assert.deepEqual(saveProblems(fullDraft({ cast: [member("a", "민;재")] })).map((p) => [p.tab, p.index, p.field]), [["cast", 0, "castName"]]);
  });

  it("'없음'처럼 상태 태그에서 빈 장면으로 읽는 말은 이름·별명으로 쓸 수 없다", () => {
    assert.deepEqual(messages([member("a", "없음")]), [[0, "name", "'없음'은(는) 장면에 아무도 없다는 뜻으로 읽는 말이라 인물 이름으로 쓸 수 없어요."]]);
    for (const name of [" None ", "-", "…", "..."]) {
      assert.deepEqual(messages([member("a", name)]).map(([index, field]) => [index, field]), [[0, "name"]], name);
    }
    assert.deepEqual(messages([member("a", "민재", { aliases: ["없음", "NONE"] })]), [
      [0, "aliases", "'없음'은(는) 장면에 아무도 없다는 뜻으로 읽는 말이라 별명으로 쓸 수 없어요."],
      [0, "aliases", "'NONE'은(는) 장면에 아무도 없다는 뜻으로 읽는 말이라 별명으로 쓸 수 없어요."],
    ]);
    assert.deepEqual(saveProblems(fullDraft({ cast: [member("a", "없음")] })).map((p) => [p.tab, p.index, p.field]), [["cast", 0, "castName"]]);
    // 그 말이 들어간 다른 이름은 쓸 수 있다.
    assert.deepEqual(messages([member("a", "없음이"), member("b", "Nonet")]), []);
  });

  it("저장 검사는 등장인물 탭·카드 번호·입력칸을 알려 준다", () => {
    const problems = saveProblems(fullDraft({ cast: [member("a", "민재"), member("b", "민재", { aliases: ["가", "나", "다", "라"] })] }));
    assert.deepEqual(
      problems.map((p) => [p.tab, p.index, p.field]),
      [["cast", 1, "castName"], ["cast", 1, "castAliases"]],
    );
    const card = saveProblems(fullDraft({ cast: [member("a", "민재", { speech: "가".repeat(CAST_CARD_MAX_CHARS + 1) })] }));
    assert.deepEqual(card.map((p) => [p.tab, p.index, p.field]), [["cast", 0, "castCard"]]);
    // 등록 필수 항목에는 인물 카드가 없다 (인물 카드 없이도 등록할 수 있다).
    assert.deepEqual(publishRequirements(fullDraft()).filter((p) => p.tab === "cast"), []);
  });
});

describe("인물 카드 저장 전 정리", () => {
  const cast = [member("a", "민재", { imageId: "img1", pinned: true, aliases: ["회장", "회장", " "] }), member("b", "서윤", { imageId: "gone" }), member("c", "")];
  const scenario = { ...emptyScenario("기본 설정"), id: "s0", situation: "학생회실.", firstMessage: '"왔어?"', castIds: ["b", "c", "zzz"], firstSpeakerId: "a" };

  it("빈 카드를 버리고 지워진 에셋·인물을 가리키는 값은 뺀다", () => {
    const checked = checkDraft(fullDraft({ cast, scenarios: [scenario, { ...emptyScenario("추가"), id: "s1", situation: "옥상.", firstMessage: '"…"', firstSpeakerId: "c" }] }), { publish: false });
    assert.equal(checked.ok, true);
    if (!checked.ok) return;
    assert.deepEqual(checked.data.cast.map((m) => [m.id, m.name, m.imageId, m.pinned, m.aliases]), [
      ["a", "민재", "img1", true, ["회장"]],
      ["b", "서윤", undefined, undefined, []],
    ]);
    assert.deepEqual(checked.data.scenarios.map((s) => [s.castIds, s.firstSpeakerId]), [[["b"], "a"], [undefined, undefined]]);
    assert.equal("castIds" in checked.data.scenarios[1], false);
    assert.equal("firstSpeakerId" in checked.data.scenarios[1], false);
  });

  it("이름 없이 얼굴 이미지·항상 불러오기만 정한 카드는 버리지 않고 이름을 요구한다 (시작 장면 인물·첫 대사 화자가 함께 사라지지 않는다)", () => {
    for (const extra of [{ imageId: "img1" }, { pinned: true }] satisfies Partial<DraftCastMember>[]) {
      const draft = fullDraft({
        cast: [member("a", "민재"), member("x", "", extra)],
        scenarios: [{ ...scenario, castIds: ["a", "x"], firstSpeakerId: "x" }],
      });
      const checked = checkDraft(draft, { publish: false });
      assert.equal(checked.ok, false, JSON.stringify(extra));
      if (checked.ok) continue;
      assert.deepEqual(
        checked.problems.map((p) => [p.tab, p.index, p.field, p.message]),
        [["cast", 1, "castName", "인물 이름을 입력해 주세요."]],
      );
      // 이름을 채우면 카드와 시작 장면의 연결이 그대로 저장된다.
      const named = checkDraft({ ...draft, cast: [member("a", "민재"), member("x", "서윤", extra)] }, { publish: false });
      assert.equal(named.ok, true);
      if (!named.ok) continue;
      assert.deepEqual(named.data.cast.map((m) => m.id), ["a", "x"]);
      assert.deepEqual([named.data.scenarios[0].castIds, named.data.scenarios[0].firstSpeakerId], [["a", "x"], "x"]);
    }
    // 지워진 에셋만 가리키는 이름 없는 카드는 손댄 곳이 없는 카드라 지금처럼 버린다.
    const gone = checkDraft(fullDraft({ cast: [member("a", "민재"), member("x", "", { imageId: "gone" })] }), { publish: false });
    assert.equal(gone.ok, true);
    if (gone.ok) assert.deepEqual(gone.data.cast.map((m) => m.id), ["a"]);
  });

  it("저장 형식: 인물 카드는 키 순서를 고정하고, 인물을 고르지 않은 시작 설정에는 키를 남기지 않는다", () => {
    const stored = storedCast([member("a", "민재", { imageId: "img1", pinned: true }), member("b", "서윤", { imageId: "gone", pinned: false })], [{ id: "img1" }]);
    assert.deepEqual(stored, [
      { id: "a", name: "민재", aliases: [], keywords: [], role: "", profile: "", speech: "", relations: "", imageId: "img1", pinned: true },
      { id: "b", name: "서윤", aliases: [], keywords: [], role: "", profile: "", speech: "", relations: "" },
    ]);
    assert.deepEqual(Object.keys(stored[0]), ["id", "name", "aliases", "keywords", "role", "profile", "speech", "relations", "imageId", "pinned"]);
    const scenarios = storedScenarios([{ ...scenario, castIds: ["b"] }, { ...emptyScenario("추가"), id: "s1", castIds: [] }], {});
    assert.deepEqual([scenarios[0].castIds, scenarios[0].firstSpeakerId], [["b"], "a"]);
    assert.deepEqual(Object.keys(scenarios[1]), ["id", "title", "situation", "firstMessage", "date", "location", "playGuide", "replySuggestions"]);
  });

  it("인물 카드가 없는 초안은 저장되는 시작 설정 모양이 인물 카드를 넣기 전과 같다", () => {
    const checked = checkDraft(fullDraft(), { publish: true });
    assert.equal(checked.ok, true);
    if (!checked.ok) return;
    assert.deepEqual(checked.data.cast, []);
    // 날짜·장소는 시작 설정마다 받는 값이다 (인물 카드와 무관). 인물 카드 키(castIds·firstSpeakerId)만 없으면 된다.
    assert.deepEqual(Object.keys(checked.data.scenarios[0]), ["id", "title", "date", "location", "situation", "firstMessage", "playGuide", "replySuggestions"]);
    assert.deepEqual(storedCast(checked.data.cast, checked.data.images), []);
  });
});

describe("인물 카드 불러오기·되살리기·비교", () => {
  const stored: CastMember[] = [
    { id: "a", name: "민재", aliases: ["회장"], keywords: ["학생회실"], role: "학생회장", profile: "설정", speech: "말투", relations: "관계", imageId: "img1", pinned: true },
    { id: "b", name: "서윤", aliases: [], keywords: [], role: "", profile: "", speech: "", relations: "" },
  ];
  const source = {
    name: "청운고 학생회",
    description: "학생회 이야기",
    systemTemplate: "simulation",
    systemPrompt: "청운고는 바닷가 언덕에 있다.",
    details: {},
    images: [
      { id: "img0", url: "/files/a.png", emotion: "표지", code: "cover" },
      { id: "img1", url: "/files/b.png", emotion: "민재", code: "minjae" },
    ],
    scenarios: [{ id: "s0", title: "기본 설정", situation: "학생회실.", firstMessage: '"왔어?"', date: "", location: "", playGuide: "", replySuggestions: [], castIds: ["b"], firstSpeakerId: "a" }],
    keywordBooks: [],
    cast: stored,
    categoryId: "romance",
    visibility: "public",
    isAdult: false,
    recommendedModel: "deepseek-v4-flash",
    chatSettings: {},
    isExclusive: false,
    tags: ["학원"],
  };

  it("저장된 캐릭터의 인물 카드와 시작 장면 인물을 편집 초안으로 옮긴다 (2026-12 전 캐릭터는 빈 목록)", () => {
    const draft = draftFromCharacter(source);
    assert.deepEqual(draft.cast, stored);
    assert.deepEqual([draft.scenarios[0].castIds, draft.scenarios[0].firstSpeakerId], [["b"], "a"]);
    assert.deepEqual(draftFromCharacter({ ...source, cast: undefined }).cast, []);
    assert.deepEqual(draftFromCharacter({ ...source, cast: null }).cast, []);
    // 다시 저장해도 바뀐 항목이 없다.
    assert.deepEqual(changedFields(comparableDraft(draft), comparableDraft(draftFromCharacter(source))), []);
  });

  it("임시 저장 스냅샷에서도 인물 카드와 시작 장면 인물이 살아난다 (없던 스냅샷은 빈 목록)", () => {
    const snapshot = JSON.parse(JSON.stringify(draftFromCharacter(source))) as unknown;
    const restored = draftFromUnknown(snapshot);
    assert.deepEqual(restored.cast, stored);
    assert.deepEqual([restored.scenarios[0].castIds, restored.scenarios[0].firstSpeakerId], [["b"], "a"]);
    const { cast: _cast, ...old } = snapshot as Record<string, unknown>;
    assert.deepEqual(draftFromUnknown(old).cast, []);
    assert.equal(_cast !== undefined, true);
  });

  it("캐릭터 불러오기는 새 ID를 붙이면서 카드 얼굴·시작 장면 인물·첫 대사 화자를 다시 잇는다", () => {
    const draft = draftFromCharacter(source);
    const fresh = withFreshIds(draft);
    const [minjae, seoyun] = fresh.cast;
    assert.notEqual(minjae.id, "a");
    assert.notEqual(fresh.images[1].id, "img1");
    assert.equal(minjae.imageId, fresh.images[1].id);
    assert.equal(seoyun.imageId, undefined);
    assert.deepEqual(fresh.scenarios[0].castIds, [seoyun.id]);
    assert.equal(fresh.scenarios[0].firstSpeakerId, minjae.id);
    assert.deepEqual(fresh.cast.map((m) => [m.name, m.role, m.pinned]), [["민재", "학생회장", true], ["서윤", "", undefined]]);
    const checked = checkDraft(fresh, { publish: true });
    assert.equal(checked.ok, true);
  });

  it("수정 등록의 바뀐 항목에 등장인물·시작 장면 등장인물이 따로 나온다", () => {
    const before = comparableDraft(draftFromCharacter(source));
    const edited = draftFromCharacter(source);
    edited.cast[1] = { ...edited.cast[1], role: "부회장" };
    assert.deepEqual(changedFields(before, comparableDraft(edited)), ["cast"]);
    const moved = draftFromCharacter(source);
    moved.scenarios[0] = { ...moved.scenarios[0], firstSpeakerId: "b" };
    assert.deepEqual(changedFields(before, comparableDraft(moved)), ["initialCast"]);
    // jsonb에서 읽어 키 순서가 달라도 같게 본다.
    const shuffled = draftFromCharacter({ ...source, cast: stored.map((m) => Object.fromEntries(Object.entries(m).reverse()) as CastMember) });
    assert.deepEqual(changedFields(before, comparableDraft(shuffled)), []);
  });

  it("인물 카드도 등록 심사 글에 들어간다 (없으면 심사 글이 지금과 같다)", () => {
    const target = { ...source, creatorComment: "" };
    const text = reviewText(target);
    // 별명과 키워드도 제작자가 쓴 글이라 심사 글에 넣는다.
    assert.match(text, /\[cast cards\]\n#1 민재 \(회장\) \[학생회실\]\n학생회장\n설정\n말투\n관계\n\n#2 서윤(\n|$)/);
    const keywordsOnly = reviewText({ ...target, cast: [{ ...stored[1], keywords: ["농구부", "체육관"] }] });
    assert.match(keywordsOnly, /\[cast cards\]\n#1 서윤 \[농구부, 체육관\](\n|$)/);
    assert.doesNotMatch(reviewText({ ...target, cast: [] }), /\[cast cards\]/);
    assert.equal(reviewText({ ...target, cast: [] }), reviewText({ ...target, cast: undefined }));
  });
});

describe("에셋 인물 분류 (castId)", () => {
  const images = [
    { id: "img0", url: "/files/a.png", emotion: "표지", code: "cover", castId: "a" },
    { id: "img1", url: "/files/b.png", emotion: "웃음", code: "minjae", castId: "a" },
    { id: "img2", url: "/files/c.png", emotion: "웃음", code: "me", castId: MAIN_CAST_ID },
    { id: "img3", url: "/files/d.png", emotion: "화남", code: "gone", castId: "gone" },
    { id: "img4", url: "/files/e.png", emotion: "놀람", code: "none" },
  ];
  const draft = () => fullDraft({ images: images.map((i) => ({ ...i })), cast: [member("a", "민재"), member("b", "서윤")] });

  it("저장 전 정리가 지워진 인물을 가리키는 분류만 미분류로 되돌린다 (본인 분류·남은 인물은 그대로)", () => {
    const pruned = pruneDraft(draft()).images;
    assert.deepEqual(
      pruned.map((i) => i.castId),
      ["a", "a", MAIN_CAST_ID, undefined, undefined],
    );
    assert.equal("castId" in pruned[3], false);
    // 인물을 지우면 그 인물로 분류한 에셋도 미분류가 된다.
    const removed = pruneDraft({ ...draft(), cast: [member("b", "서윤")] }).images;
    assert.deepEqual(
      removed.map((i) => i.castId),
      [undefined, undefined, MAIN_CAST_ID, undefined, undefined],
    );
  });

  it("저장 모양: 대표 이미지는 분류를 남기지 않고, 다시 불러오면 분류가 그대로다", () => {
    const stored = storedImages(pruneDraft(draft()).images);
    assert.deepEqual(
      stored.map((i) => i.castId),
      [undefined, "a", MAIN_CAST_ID, undefined, undefined],
    );
    const loaded = draftFromCharacter({ ...draftSource(), images: stored });
    assert.deepEqual(
      loaded.images.map((i) => i.castId),
      [undefined, "a", MAIN_CAST_ID, undefined, undefined],
    );
    const restored = draftFromUnknown(JSON.parse(JSON.stringify(loaded)));
    assert.deepEqual(restored.images, loaded.images);
    // 분류만 바꿔도 수정 등록의 '캐릭터 에셋' 변경으로 잡힌다.
    const moved = { ...loaded, images: loaded.images.map((i) => (i.id === "img4" ? { ...i, castId: "b" } : i)) };
    assert.deepEqual(changedFields(comparableDraft(loaded), comparableDraft(moved)), ["emotionImages"]);
    assert.deepEqual(changedFields(comparableDraft(loaded), comparableDraft(draftFromCharacter({ ...draftSource(), images: stored }))), []);
  });

  it("캐릭터 불러오기는 분류를 새 인물 ID로 다시 잇는다 (본인 분류는 그대로)", () => {
    const fresh = withFreshIds(pruneDraft(draft()));
    const [minjae] = fresh.cast;
    assert.deepEqual(
      fresh.images.map((i) => i.castId),
      [minjae.id, minjae.id, MAIN_CAST_ID, undefined, undefined],
    );
  });

  function draftSource() {
    return {
      name: "청운고 학생회",
      description: "학생회 이야기",
      systemTemplate: "simulation",
      systemPrompt: "청운고는 바닷가 언덕에 있다.",
      details: {},
      images: [] as CharacterImage[],
      scenarios: [{ id: "s0", title: "기본 설정", situation: "학생회실.", firstMessage: '"왔어?"', date: "", location: "", playGuide: "", replySuggestions: [] }],
      keywordBooks: [],
      cast: [member("a", "민재"), member("b", "서윤")],
      categoryId: "romance",
      visibility: "public",
      isAdult: false,
      recommendedModel: "deepseek-v4-flash",
      chatSettings: {},
      isExclusive: false,
      tags: ["학원"],
    };
  }
});

describe("이름이 다른 이름 안에 들어 있을 때의 안내 (castOverlapNotes)", () => {
  const card = (over: Partial<CastDraftMember>): CastDraftMember => ({
    id: "x",
    name: "",
    aliases: [],
    keywords: [],
    role: "",
    profile: "",
    speech: "",
    relations: "",
    ...over,
  });

  it("짧은 이름의 카드에 긴 이름을 먼저 찾는다고 알리고, 한 글자 이름은 조사·호칭 경계를 알린다", () => {
    const notes = castOverlapNotes([card({ id: "a", name: "윤" }), card({ id: "b", name: "윤서" })], "한별");
    assert.equal(notes.length, 1);
    assert.equal(notes[0].index, 0);
    assert.equal(notes[0].field, "name");
    assert.match(notes[0].message, /'윤'이 윤서의 이름 '윤서' 안에 들어 있어요/);
    assert.match(notes[0].message, /더 긴 이름 '윤서'를 먼저 찾고/);
    assert.match(notes[0].message, /뒤에 조사나 호칭이 붙을 때\(윤이, 윤 선배\)만 찾아요/);
  });

  it("별명끼리·캐릭터 본인 이름과도 보고, 두 글자 이상이면 경계 안내는 붙이지 않는다", () => {
    const notes = castOverlapNotes([card({ id: "a", name: "서준", aliases: ["준이"] }), card({ id: "b", name: "도윤", aliases: ["준이형"] })], "한별이");
    assert.deepEqual(
      notes.map((n) => [n.index, n.field]),
      [[0, "aliases"]],
    );
    assert.doesNotMatch(notes[0].message, /한 글자/);
    const main = castOverlapNotes([card({ id: "a", name: "한별이" })], "한별");
    assert.deepEqual(
      main.map((n) => [n.index, n.field]),
      [[0, "name"]],
    );
    assert.match(main[0].message, /^캐릭터 이름 '한별'이 /);
  });

  it("같은 인물의 이름·별명끼리, 똑같은 이름, 빈 카드는 보지 않고 저장도 막지 않는다", () => {
    assert.deepEqual(castOverlapNotes([card({ id: "a", name: "윤서", aliases: ["윤"] })], "한별"), []);
    assert.deepEqual(castOverlapNotes([card({ id: "a", name: "윤" }), card({ id: "b", name: "윤" })], ""), []);
    assert.deepEqual(castOverlapNotes([card({ id: "a" }), card({ id: "b", name: "윤서" })], ""), []);
    const cast = [card({ id: "a", name: "윤" }), card({ id: "b", name: "윤서" })];
    assert.deepEqual(castProblems(cast, "한별"), []);
  });
});
