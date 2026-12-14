import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { CHARACTER_TAGLINE_MAX } from "@/lib/config";
import {
  canPreview,
  changedFields,
  checkDraft,
  draftFromCharacter,
  draftFromUnknown,
  DRAFT_LIMITS,
  EDITOR_TABS,
  emptyDraft,
  emptyKeywordBook,
  emptyScenario,
  isEmptyScenario,
  migrateLegacyDetails,
  newImageCode,
  pruneDraft,
  rofanTags,
  publishRequirements,
  scenarioStart,
  tabForPath,
  withImageCodes,
  withFreshIds,
  type CharacterDraft,
} from "@/lib/validation/character";

/** 등록 필수 항목을 모두 채운 초안 */
function fullDraft(over: Partial<CharacterDraft> = {}): CharacterDraft {
  return {
    ...emptyDraft(),
    name: "한서린",
    description: "법무팀 에이스와의 비밀 연애",
    systemPrompt: "# 캐릭터 시트: 한서린",
    images: [{ id: "img0", url: "/files/a.png", emotion: "표지", code: "cover" }],
    scenarios: [{ ...emptyScenario("기본 설정"), id: "s0", situation: "회의실에서 마주친다.", firstMessage: "\"또 너야?\"" }],
    visibility: "public",
    categoryId: "romance",
    tags: ["순애"],
    recommendedModel: "deepseek-v4-flash",
    ...over,
  };
}

const issue = (input: unknown) => {
  const checked = checkDraft(input, { publish: false });
  assert.equal(checked.ok, false);
  return checked.ok ? null : checked;
};

describe("제작 단계 (투킷 탭)", () => {
  it("프로필 → 캐릭터 설정 → 등장인물 → 에셋 → 시작 상황 → 로어북 → 기타 설정 순서다", () => {
    assert.deepEqual(EDITOR_TABS, ["profile", "details", "cast", "asset", "start", "keyword", "other"]);
  });

  it("입력 오류는 그 입력이 있는 탭으로 보낸다", () => {
    assert.equal(tabForPath(["name"]), "profile");
    assert.equal(tabForPath(["description"]), "profile");
    assert.equal(tabForPath(["images", 0]), "profile");
    assert.equal(tabForPath(["images", 1]), "asset");
    assert.equal(tabForPath(["systemPrompt"]), "details");
    assert.equal(tabForPath(["details", "jobs"]), "details");
    assert.equal(tabForPath(["cast", 1, "name"]), "cast");
    assert.equal(tabForPath(["scenarios", 2, "title"]), "start");
    assert.equal(tabForPath(["keywordBooks", 0]), "keyword");
    assert.equal(tabForPath(["chatSettings", "lorebookMax"]), "keyword");
    assert.equal(tabForPath(["chatSettings", "modelConfig"]), "other");
    assert.equal(tabForPath(["tags"]), "other");
  });
});

describe("투킷 한도", () => {
  it("이름 20자·작품 소개 3,000자·AI용 인물 요약 500자", () => {
    assert.equal(checkDraft(fullDraft({ name: "가".repeat(20) }), { publish: false }).ok, true);
    assert.equal(issue(fullDraft({ name: "가".repeat(21) }))?.message, "이름은 20자를 초과할 수 없습니다.");
    assert.ok(checkDraft(fullDraft({ description: "가".repeat(3000), aiSummary: "나".repeat(500) }), { publish: true }).ok);
    assert.equal(issue(fullDraft({ description: "가".repeat(3001) }))?.field, "description");
    assert.equal(issue(fullDraft({ aiSummary: "나".repeat(501) }))?.field, "aiSummary");
  });

  it("상세 프롬프트는 모든 템플릿에서 10,000자", () => {
    const at = (systemTemplate: CharacterDraft["systemTemplate"], length: number) =>
      checkDraft(fullDraft({ systemTemplate, systemPrompt: "가".repeat(length) }), { publish: false });
    for (const template of ["default", "roleplay", "simulation", "custom", "custom_plus"] as const) {
      assert.equal(at(template, 10000).ok, true, template);
      const over = at(template, 10001);
      assert.equal(over.ok, false, template);
      if (!over.ok) assert.deepEqual([over.tab, over.message], ["details", "캐릭터 상세 설정 최대 길이를 초과했어요"]);
    }
  });

  it("에셋 100장, 시작 설정 3개(기본+추가 2), 로어북 100개, 해시태그 10개", () => {
    const image = (i: number) => ({ id: `i${i}`, url: `/files/${i}.png`, emotion: "기쁨", code: `c${i}` });
    assert.equal(checkDraft(fullDraft({ images: Array.from({ length: 100 }, (_, i) => image(i)) }), { publish: false }).ok, true);
    assert.equal(issue(fullDraft({ images: Array.from({ length: 101 }, (_, i) => image(i)) }))?.message, "에셋은 100장까지 등록할 수 있어요");

    const scenario = (i: number) => ({ ...emptyScenario(`설정 ${i}`), situation: "상황", firstMessage: "대사" });
    assert.equal(checkDraft(fullDraft({ scenarios: [0, 1, 2].map(scenario) }), { publish: false }).ok, true);
    assert.equal(issue(fullDraft({ scenarios: [0, 1, 2, 3].map(scenario) }))?.message, "시작 설정은 최대 2개까지 추가할 수 있습니다.");

    const book = (i: number) => ({ ...emptyKeywordBook(i), keywords: ["키"], content: "내용" });
    assert.equal(checkDraft(fullDraft({ keywordBooks: Array.from({ length: 100 }, (_, i) => book(i)) }), { publish: false }).ok, true);
    assert.equal(issue(fullDraft({ keywordBooks: Array.from({ length: 101 }, (_, i) => book(i)) }))?.tab, "keyword");

    assert.equal(issue(fullDraft({ tags: Array.from({ length: 11 }, (_, i) => `태그${i}`) }))?.message, "해시태그는 최대 10개까지만 추가할 수 있습니다.");
  });

  it("첫 상황과 대사를 독립적으로 저장하고 복원·가져오기·채팅 테스트까지 유지한다", () => {
    const scenarios = [[1400, 250], [2000, 500], [2000, 500]].map(([n, m], i) => ({
      ...emptyScenario("장면" + i), situation: "가".repeat(n - 1) + i, firstMessage: "나".repeat(m - 1) + i,
      date: "오늘", location: "문 앞",
    }));
    for (const publish of [false, true]) {
      const checked = checkDraft(fullDraft({ scenarios }), { publish });
      assert.ok(checked.ok);
      const draft = draftFromUnknown(checked.data);
      assert.deepEqual(draft.scenarios, scenarios);
      withFreshIds(draft).scenarios.forEach((s, i) => {
        assert.ok(canPreview(draft, i));
        assert.deepEqual({ ...s, id: scenarios[i].id }, scenarios[i]);
      });
    }
    scenarios[2].situation += "초과";
    scenarios[2].firstMessage += "초과";
    const over = draftFromUnknown(fullDraft({ scenarios }));
    assert.deepEqual(over.scenarios, scenarios);
    assert.equal(canPreview(over, 2), false);
    assert.deepEqual(issue(over)?.problems.map(({ index, field }) => [index, field]), [[2, "situation"], [2, "firstMessage"]]);
  });

  it("시작 상황은 이름 15자·첫 상황 2,000자·첫 대사 500자·추천 답변 3개×200자, 로어북은 제목 20자·키워드 5개·내용 500자", () => {
    const s = fullDraft().scenarios[0];
    assert.equal(issue(fullDraft({ scenarios: [{ ...s, title: "가".repeat(16) }] }))?.index, 0);
    assert.equal(issue(fullDraft({ scenarios: [{ ...s, situation: "가".repeat(2001) }] }))?.message, "첫 상황은 2,000자를 초과할 수 없습니다.");
    assert.equal(issue(fullDraft({ scenarios: [{ ...s, firstMessage: "가".repeat(501) }] }))?.message, "첫 대사는 500자를 초과할 수 없습니다.");
    assert.equal(issue(fullDraft({ scenarios: [{ ...s, replySuggestions: ["가".repeat(201)] }] }))?.message, "추천 답변은 200자를 초과할 수 없습니다.");
    const book = { ...emptyKeywordBook(1), keywords: ["키"], content: "내용" };
    assert.equal(issue(fullDraft({ keywordBooks: [{ ...book, title: "가".repeat(21) }] }))?.message, "로어북 제목은 최대 20자까지만 입력할 수 있습니다.");
    assert.equal(issue(fullDraft({ keywordBooks: [{ ...book, keywords: ["1", "2", "3", "4", "5", "6"] }] }))?.message, "키워드는 최대 5개까지만 추가할 수 있습니다.");
    assert.equal(issue(fullDraft({ keywordBooks: [{ ...book, content: "가".repeat(501) }] }))?.message, "로어북 내용은 최대 500자까지만 입력할 수 있습니다.");
  });

  it("상세 정보: 캐릭터 정보 1,000자, 칩은 목록마다 10개·칩당 20자", () => {
    assert.equal(DRAFT_LIMITS.detailInfo, 1000);
    assert.equal(checkDraft(fullDraft({ details: { info: "가".repeat(1000) } }), { publish: true }).ok, true);
    assert.equal(issue(fullDraft({ details: { info: "가".repeat(DRAFT_LIMITS.detailInfo + 1) } }))?.tab, "details");
    assert.equal(issue(fullDraft({ details: { jobs: Array.from({ length: 11 }, (_, i) => `직업${i}`) } }))?.tab, "details");
    assert.equal(issue(fullDraft({ details: { likeTags: ["가".repeat(21)] } }))?.tab, "details");
  });

  it("시작 설정의 날짜·장소는 각 50자, 넘으면 시작 상황 탭 문제다", () => {
    const scenario = fullDraft().scenarios[0];
    assert.equal(checkDraft(fullDraft({ scenarios: [{ ...scenario, date: "가".repeat(50), location: "나".repeat(50) }] }), { publish: true }).ok, true);
    const problem = issue(fullDraft({ scenarios: [{ ...scenario, date: "가".repeat(51) }] }));
    assert.equal(problem?.tab, "start");
    assert.equal(problem?.index, 0);
  });

  it("이미지 코드는 캐릭터 안에서 겹치면 안 된다(대소문자 무시)", () => {
    const images = [
      { id: "a", url: "/files/a.png", emotion: "표지", code: "Abc" },
      { id: "b", url: "/files/b.png", emotion: "기쁨", code: "abc" },
    ];
    const checked = issue(fullDraft({ images }));
    assert.deepEqual([checked?.tab, checked?.index, checked?.message], ["asset", 1, "이미지 코드 'abc'가 겹쳐요"]);
  });
});

describe("등록 필수 항목 (투킷)", () => {
  it("빈 초안은 탭 순서대로 빠진 필수 항목을 모두 알려 준다", () => {
    const problems = publishRequirements(emptyDraft());
    assert.deepEqual(
      problems.map((p) => [p.tab, p.field]),
      [
        ["profile", "image"],
        ["profile", "name"],
        ["profile", "description"],
        ["details", "systemPrompt"],
        ["start", "situation"],
        ["start", "firstMessage"],
        ["other", "visibility"],
        ["other", "category"],
        ["other", "tags"],
        ["other", "recommendedModel"],
      ],
    );
    const checked = checkDraft(emptyDraft(), { publish: true });
    assert.equal(checked.ok, false);
    if (!checked.ok) {
      assert.equal(checked.tab, "profile");
      assert.equal(checked.message, "프로필, 캐릭터 설정, 시작 상황, 기타 설정 및 등록 탭의 필수 항목을 입력해 주세요");
      assert.equal(checked.problems.length, problems.length);
    }
  });

  it("에셋 감정·추가 시작 설정·로어북 제목·내용·키워드도 필수다", () => {
    const draft = fullDraft({
      images: [...fullDraft().images, { id: "i1", url: "/files/b.png", emotion: " " }],
      scenarios: [...fullDraft().scenarios, { ...emptyScenario(""), id: "s1", situation: "두 번째" }],
      keywordBooks: [{ id: "k0", title: "", keywords: [], content: "세계관" }],
    });
    assert.deepEqual(
      publishRequirements(draft).map((p) => [p.tab, p.index, p.field]),
      [
        ["asset", 1, "emotion"],
        ["start", 1, "scenarioTitle"],
        ["start", 1, "firstMessage"],
        ["keyword", 0, "lorebookTitle"],
        ["keyword", 0, "lorebookKeywords"],
      ],
    );
  });

  it("모두 채우면 등록할 수 있고 임시 저장은 필수 항목을 보지 않는다", () => {
    assert.equal(checkDraft(fullDraft(), { publish: true }).ok, true);
    assert.equal(checkDraft(emptyDraft(), { publish: false }).ok, true);
  });

  it("감정을 고르지 않은 에셋은 임시 저장할 수 있고 등록할 때만 막는다 (대표 이미지는 감정이 없어도 된다)", () => {
    const draft = fullDraft({
      images: [
        { id: "i0", url: "/files/a.png", emotion: "" },
        { id: "i1", url: "/files/b.png", emotion: "" },
      ],
    });
    assert.equal(checkDraft(draft, { publish: false }).ok, true);
    const published = checkDraft(draft, { publish: true });
    assert.equal(published.ok, false);
    if (!published.ok) assert.deepEqual(published.problems.map((p) => [p.tab, p.index, p.field]), [["asset", 1, "emotion"]]);
  });
});

describe("저장 전 정리 (pruneDraft)", () => {
  it("빈 추가 시작 설정·빈 로어북·빈 추천 답변을 버리고 기본 시작 설정은 남긴다", () => {
    const draft = {
      ...emptyDraft(),
      scenarios: [
        emptyScenario("기본 설정"),
        emptyScenario(""),
        { ...emptyScenario("추가"), situation: "상황", replySuggestions: ["안녕", "", "  "] },
      ],
      keywordBooks: [emptyKeywordBook(1), { ...emptyKeywordBook(2), keywords: ["키"] }],
    };
    const pruned = pruneDraft(draft);
    assert.deepEqual(
      pruned.scenarios.map((s) => s.title),
      ["기본 설정", "추가"],
    );
    assert.deepEqual(pruned.scenarios[0].replySuggestions, []);
    assert.deepEqual(pruned.scenarios[1].replySuggestions, ["안녕"]);
    assert.deepEqual(
      pruned.keywordBooks.map((b) => b.title),
      ["로어북 2"],
    );
  });

  it("checkDraft도 정리된 초안을 돌려준다", () => {
    const checked = checkDraft({ ...fullDraft(), scenarios: [...fullDraft().scenarios, emptyScenario("")] }, { publish: true });
    assert.equal(checked.ok, true);
    if (checked.ok) assert.equal(checked.data.scenarios.length, 1);
  });
});

describe("채팅 테스트 시작 조건 (canPreview)", () => {
  it("대표 이미지·이름·소개·상세 프롬프트·고른 시작 설정의 이름·첫 상황·첫 대사가 모두 있어야 한다", () => {
    const draft = fullDraft();
    assert.equal(canPreview(draft), true);
    assert.equal(canPreview({ ...draft, images: [] }), false);
    assert.equal(canPreview({ ...draft, name: " " }), false);
    assert.equal(canPreview({ ...draft, description: "" }), false);
    assert.equal(canPreview({ ...draft, systemPrompt: "  " }), false);
    assert.equal(canPreview({ ...draft, scenarios: [{ ...draft.scenarios[0], firstMessage: "" }] }), false);
  });

  it("고른 시작 설정을 본다. 없는 번호면 기본 설정으로 본다", () => {
    const draft = fullDraft({ scenarios: [...fullDraft().scenarios, { ...emptyScenario("추가"), situation: "상황만" }] });
    assert.equal(canPreview(draft, 0), true);
    assert.equal(canPreview(draft, 1), false);
    assert.equal(canPreview(draft, 5), true);
  });

  it("공개 여부·카테고리·해시태그 같은 기타 설정은 보지 않는다", () => {
    assert.equal(canPreview(fullDraft({ visibility: "", categoryId: null, tags: [], recommendedModel: null })), true);
  });
});

describe("이전 상세 정보 옮기기", () => {
  it("AI에 보내던 이전 항목은 상세 프롬프트 맨 앞으로, 직업·좋아하는 것 등은 칩으로 옮긴다", () => {
    const { details, systemPrompt } = migrateLegacyDetails(
      { gender: "여성", age: "28세", job: "변호사, 법무팀", likes: "커피/고양이", height: "165cm", info: "에이스" },
      "본문",
      "3월 2일",
      "법무팀 사무실",
    );
    assert.equal(systemPrompt, "성별: 여성\n나이: 28세\n직업: 변호사, 법무팀\n좋아하는 것: 커피/고양이\n\n본문");
    assert.equal(details.info, "에이스");
    assert.equal(details.height, "165cm");
    assert.deepEqual(details.jobs, ["변호사", "법무팀"]);
    assert.deepEqual(details.likeTags, ["커피", "고양이"]);
    assert.deepEqual(details.dislikeTags, []);
    assert.equal(details.date, "3월 2일");
    assert.equal(details.location, "법무팀 사무실");
    assert.ok(!("gender" in details));
  });

  it("이미 새 형식이면 상세 프롬프트를 그대로 두고 칩 목록을 쓴다", () => {
    const { details, systemPrompt } = migrateLegacyDetails({ jobs: ["⚖️ 변호사"], date: "4월" }, "본문", "3월 2일");
    assert.equal(systemPrompt, "본문");
    assert.deepEqual(details.jobs, ["⚖️ 변호사"]);
    assert.equal(details.date, "4월");
  });
});

describe("이전 형식 스냅샷 되살리기 (draftFromUnknown)", () => {
  it("상세 정보 문자열·시작 상황 날짜·이전 채팅 설정을 새 형식으로 옮기고 빠진 항목은 버린다", () => {
    const old = {
      name: "홍사장",
      description: "카페 사장",
      systemPrompt: "설정",
      details: { gender: "남성", job: "카페 사장" },
      images: [{ id: "i0", url: "/files/a.png", emotion: "기본" }],
      scenarios: [
        { id: "s1", title: "첫 만남", situation: "카페", firstMessage: "어서 와", date: "6월", location: "카페", playGuide: "", replySuggestions: ["안녕"] },
      ],
      keywordBooks: [],
      categoryId: "romance",
      tags: ["순애"],
      visibility: "public",
      isAdult: false,
      recommendedModel: null,
      chatSettings: { outputLevel: 3, thinkingLevel: "medium", storyMode: true, lorebookMax: 8 },
      isExclusive: false,
      pairing: "hl",
      creatorComment: "코멘트",
      nonCommercial: false,
      voice: null,
    };
    const draft = draftFromUnknown(old);
    assert.equal(draft.systemTemplate, "default");
    assert.equal(draft.systemPrompt, "성별: 남성\n직업: 카페 사장\n\n설정");
    assert.deepEqual(draft.details.jobs, ["카페 사장"]);
    assert.equal(draft.details.date, "6월");
    assert.equal(draft.details.location, "카페");
    assert.deepEqual(draft.scenarios[0], {
      id: "s1",
      title: "첫 만남",
      date: "6월",
      location: "카페",
      situation: "카페",
      firstMessage: "어서 와",
      playGuide: "",
      replySuggestions: ["안녕", "", ""],
    });
    assert.equal(draft.chatSettings.lorebookMax, 8);
    // 이전 답변 길이 '길게'(3)·생각 보통은 채팅과 같은 변환으로 2x·보통이 된다.
    assert.deepEqual(draft.chatSettings.modelConfig, { mode: "bulk", outputLevel: 2, thinkingLevel: "mid", models: [] });
    assert.ok(!("outputLevel" in draft.chatSettings));
    for (const key of ["pairing", "creatorComment", "nonCommercial", "voice"]) assert.ok(!(key in draft), key);
  });

  it("새 한도를 넘는 예전 시작 상황·로어북·상세 정보는 버리지 않고 남긴다 (등록·저장 검사가 줄이게 한다)", () => {
    const longMessage = "가".repeat(600);
    const draft = draftFromUnknown({
      name: "홍사장",
      scenarios: [
        { id: "s1", title: "첫 만남", situation: "카페", firstMessage: longMessage, playGuide: "", replySuggestions: [] },
        { id: "s2", title: "두 번째", situation: "밤", firstMessage: "안녕", playGuide: "", replySuggestions: [] },
      ],
      keywordBooks: [{ id: "k1", title: "카페", keywords: ["a", "b", "c", "d", "e", "f"], content: "나".repeat(800) }],
      details: { height: "키".repeat(80) },
    });
    assert.equal(draft.name, "홍사장");
    assert.deepEqual(draft.scenarios.map((s) => [s.id, s.firstMessage.length]), [["s1", 600], ["s2", 2]]);
    assert.equal(draft.keywordBooks[0].keywords.length, 6);
    assert.equal(draft.keywordBooks[0].content.length, 800);
    assert.equal(draft.details.height?.length, 80);
    const checked = checkDraft(draft, { publish: false });
    assert.equal(checked.ok, false);
  });

  it("검증에 실패하면 읽을 수 있는 항목만 살리고, 시작 설정이 없으면 기본 설정을 둔다", () => {
    const draft = draftFromUnknown({ name: "가".repeat(30), description: "소개", scenarios: [] });
    assert.equal(draft.name, "");
    assert.equal(draft.description, "소개");
    assert.equal(draft.scenarios.length, 1);
    assert.equal(draftFromUnknown(null).scenarios[0].title, "기본 설정");
  });
});

describe("시작 설정의 날짜·장소 (scenarioStart)", () => {
  it("시작 설정에 키가 있으면 그 값을(빈 글 포함), 없으면 상세 정보의 예전 값을 쓴다", () => {
    assert.deepEqual(scenarioStart({ date: " 3월 ", location: "" }, { date: "예전", location: "예전 장소" }), { date: "3월", location: "" });
    assert.deepEqual(scenarioStart({}, { date: " 6월 ", location: "카페" }), { date: "6월", location: "카페" });
    assert.deepEqual(scenarioStart({}, null), { date: "", location: "" });
  });

  it("2026-10-30~12 형식 스냅샷(날짜·장소가 상세 정보에만 있음)은 시작 설정마다 그 값으로 채운다", () => {
    const draft = draftFromUnknown({
      name: "윤재",
      details: { info: "정보", date: "3월 2일 오후", location: "회의실" },
      scenarios: [
        { id: "a", title: "기본", situation: "s", firstMessage: "f", playGuide: "", replySuggestions: [] },
        { id: "b", title: "추가", situation: "s", firstMessage: "f", playGuide: "", replySuggestions: [] },
      ],
    });
    assert.deepEqual(
      draft.scenarios.map((s) => [s.id, s.date, s.location]),
      [
        ["a", "3월 2일 오후", "회의실"],
        ["b", "3월 2일 오후", "회의실"],
      ],
    );
    // 상세 정보의 예전 키는 지우지 않는다.
    assert.equal(draft.details.date, "3월 2일 오후");
  });

  it("새 형식 스냅샷은 시작 설정마다 다른 값과 비워 둔 칸을 그대로 둔다", () => {
    const draft = draftFromUnknown({
      details: { date: "예전" },
      scenarios: [
        { id: "a", title: "기본", date: "밤", location: "옥상", situation: "s", firstMessage: "f", playGuide: "", replySuggestions: [] },
        { id: "b", title: "추가", date: "", location: "", situation: "s", firstMessage: "f", playGuide: "", replySuggestions: [] },
      ],
    });
    assert.deepEqual(
      draft.scenarios.map((s) => [s.date, s.location]),
      [
        ["밤", "옥상"],
        ["", ""],
      ],
    );
  });

  it("저장된 캐릭터는 시작 설정에 저장된 날짜·장소를 쓴다", () => {
    const draft = draftFromCharacter({
      name: "윤재",
      description: "소개",
      systemTemplate: "default",
      systemPrompt: "설정",
      details: { date: "기본 날짜", location: "기본 장소" },
      images: [],
      scenarios: [
        { id: "a", title: "기본", situation: "s", firstMessage: "f", date: "기본 날짜", location: "기본 장소", playGuide: "", replySuggestions: [] },
        { id: "b", title: "추가", situation: "s", firstMessage: "f", date: "", location: "다른 장소", playGuide: "", replySuggestions: [] },
      ],
      keywordBooks: [],
      categoryId: "romance",
      visibility: "public",
      isAdult: false,
      recommendedModel: null,
      chatSettings: {},
      isExclusive: false,
      tags: [],
    });
    assert.deepEqual(
      draft.scenarios.map((s) => [s.date, s.location]),
      [
        ["기본 날짜", "기본 장소"],
        ["", "다른 장소"],
      ],
    );
  });

  it("날짜·장소만 적은 추가 시작 설정은 빈 설정이 아니다", () => {
    assert.equal(isEmptyScenario(emptyScenario()), true);
    assert.equal(isEmptyScenario({ ...emptyScenario(), date: "밤" }), false);
  });
});

describe("이미지 코드 자동 생성", () => {
  it("코드가 없는 이미지에만 겹치지 않는 소문자·숫자 5자 코드를 붙인다", () => {
    const images = withImageCodes([{ code: "abcde" }, {}, { code: "" }, {}]);
    assert.equal(images[0].code, "abcde");
    const codes = images.map((i) => i.code ?? "");
    for (const code of codes.slice(1)) assert.match(code, /^[a-z0-9]{5}$/);
    assert.equal(new Set(codes).size, codes.length);
  });

  it("이미 쓴 코드는 대소문자 없이 피한다", () => {
    for (let i = 0; i < 50; i++) assert.notEqual(newImageCode(["ABCDE"]), "abcde");
  });
});

describe("수정 등록의 바뀐 항목 (changedFields)", () => {
  it("같으면 빈 목록이고, 추천 답변의 빈칸 차이는 바뀐 것으로 보지 않는다", () => {
    const draft = fullDraft();
    assert.deepEqual(changedFields(draft, structuredClone(draft)), []);
    const padded = fullDraft({ scenarios: [{ ...draft.scenarios[0], replySuggestions: ["안녕", "", ""] }] });
    const trimmed = fullDraft({ scenarios: [{ ...draft.scenarios[0], replySuggestions: ["안녕"] }] });
    assert.deepEqual(changedFields(padded, trimmed), []);
  });

  it("바뀐 항목을 업데이트 항목 순서로 돌려준다", () => {
    const before = fullDraft();
    const after = fullDraft({
      tags: ["순애", "집착"],
      name: "한서린2",
      scenarios: [{ ...before.scenarios[0], situation: "옥상에서 마주친다." }],
      chatSettings: { ...before.chatSettings, lorebookMax: 10 },
      images: [...before.images, { id: "i1", url: "/files/b.png", emotion: "기쁨", code: "joy01" }],
    });
    assert.deepEqual(changedFields(before, after), ["name", "emotionImages", "initialAction", "creatorKeywordBookLimit", "tags"]);
  });
});

describe("기존 캐릭터를 편집 초안으로 (draftFromCharacter)", () => {
  const saved = {
    name: "윤재",
    description: "소개",
    systemTemplate: "default",
    systemPrompt: "설정",
    details: {},
    images: [],
    scenarios: [],
    keywordBooks: [],
    categoryId: "romance",
    visibility: "public",
    isAdult: false,
    recommendedModel: null,
    chatSettings: {},
    isExclusive: false,
  };

  it("로판 전환은 카테고리로만 정해진 관계 장르를 태그로 보존하고 기존 태그를 중복 추가하지 않는다", () => {
    assert.deepEqual(rofanTags("gl", ["계약결혼"]), ["GL", "계약결혼"]);
    assert.deepEqual(rofanTags("bl", ["HL"]), ["BL", "HL"]);
    assert.deepEqual(rofanTags("bl", ["bl", "로판"]), ["bl", "로판"]);
    assert.deepEqual(rofanTags("fantasy", ["로판"]), ["로판"]);
  });

  it("표지 수정 초안을 불러올 때 코드가 없던 에셋의 새 코드를 비교 기준에도 쓴다", () => {
    const images = [{ id: "m", url: "/files/main.png", emotion: "표지" }, { id: "e", url: "/files/e.png", emotion: "평온" }];
    const source = { ...saved, tags: [], images };
    const draft = { ...draftFromCharacter(source), coverImage: "/files/other.png" };
    const live = draftFromCharacter(source, draft.images);
    assert.deepEqual(changedFields(live, { ...draft, scenarios: live.scenarios }), ["coverImage"]);
  });

  it("예전 관계 장르 태그는 태그가 이미 10개여도 잘라 내지 않는다 (저장 검사가 하나를 지우게 한다)", () => {
    const tags = Array.from({ length: 10 }, (_, i) => `태그${i}`);
    const hl = draftFromCharacter({ ...saved, tags, pairing: "hl" });
    assert.deepEqual(hl.tags.slice(0, 1), ["HL"]);
    assert.equal(hl.tags.length, 11);
    const both = draftFromCharacter({ ...saved, tags: tags.slice(0, 9), pairing: "both" });
    assert.deepEqual(both.tags.slice(0, 2), ["BL", "HL"]);
    assert.equal(checkDraft(hl, { publish: false }).ok, false);
  });

  it("GL 캐릭터는 #GL을 붙이고, GL 카테고리면 카테고리만으로 GL이라 붙이지 않는다", () => {
    assert.deepEqual(draftFromCharacter({ ...saved, tags: ["순애"], pairing: "gl" }).tags, ["GL", "순애"]);
    assert.deepEqual(draftFromCharacter({ ...saved, categoryId: "gl", tags: ["순애"], pairing: "gl" }).tags, ["순애"]);
    assert.deepEqual(draftFromCharacter({ ...saved, tags: ["gl"], pairing: "gl" }).tags, ["gl"]);
  });

  it("예전 답변 길이·생각 설정을 권장 출력량으로 옮긴다 (없으면 기본값)", () => {
    const old = draftFromCharacter({ ...saved, tags: [], chatSettings: { outputLevel: 4, thinkingLevel: "none" } });
    assert.deepEqual(old.chatSettings.modelConfig, { mode: "bulk", outputLevel: 3, thinkingLevel: "low", models: [] });
    const plain = draftFromCharacter({ ...saved, tags: [] });
    assert.deepEqual(plain.chatSettings.modelConfig, { mode: "bulk", outputLevel: 1, thinkingLevel: "low", models: [] });
  });
});

describe("한 줄 소개·썸네일 (2026-12)", () => {
  it("한 줄 소개는 앞뒤 빈칸을 빼고 줄바꿈·연속 빈칸을 한 칸으로 줄이며, 한도를 넘으면 그 칸 문제로 알린다", () => {
    const checked = checkDraft({ ...fullDraft(), tagline: "  계약 결혼\n\n3년 차,   남편이  " }, { publish: false });
    assert.ok(checked.ok);
    assert.equal(checked.ok && checked.data.tagline, "계약 결혼 3년 차, 남편이");
    const tooLong = issue({ ...fullDraft(), tagline: "가".repeat(CHARACTER_TAGLINE_MAX + 1) });
    assert.equal(tooLong?.field, "tagline");
    assert.equal(tooLong?.tab, "profile");
  });

  it("비공개 에셋과 같은 파일로 썸네일을 지정하면 저장하지 않는다", () => {
    const hidden = { id: "h", url: "/files/hidden.png", emotion: "놀람", hidden: true };
    assert.equal(issue(fullDraft({ images: [...fullDraft().images, hidden], coverImage: hidden.url }))?.field, "coverImage");
  });

  it("썸네일은 비우거나 허용된 이미지 주소만 받는다", () => {
    for (const coverImage of ["", "/files/u/me/cover.png", "https://cdn.example/cover.webp"]) {
      assert.ok(checkDraft({ ...fullDraft(), coverImage }, { publish: false }).ok, coverImage);
    }
    const bad = issue({ ...fullDraft(), coverImage: "javascript:alert(1)" });
    assert.equal(bad?.field, "coverImage");
    assert.equal(bad?.tab, "profile");
  });

  it("예전 초안·캐릭터에는 두 칸이 없어도 빈 글로 채운다", () => {
    assert.equal(emptyDraft().tagline, "");
    assert.equal(emptyDraft().coverImage, "");
    const legacy: Record<string, unknown> = { ...fullDraft() };
    delete legacy.tagline;
    delete legacy.coverImage;
    const checked = checkDraft(legacy, { publish: false });
    assert.ok(checked.ok);
    assert.equal(checked.ok && checked.data.tagline, "");
    assert.equal(checked.ok && checked.data.coverImage, "");
  });

  it("수정 등록의 바뀐 항목에 한 줄 소개·썸네일이 업데이트 항목 순서로 들어간다", () => {
    const before = fullDraft();
    const after = fullDraft({ tagline: "새 한 줄", coverImage: "/files/u/me/cover.png", description: "새 소개" });
    assert.deepEqual(changedFields(before, after), ["tagline", "description", "coverImage"]);
  });
});
