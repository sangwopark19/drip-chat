import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { COVER_LABEL } from "@/lib/chat-format";
import { changedFields, DEFAULT_MODEL_CONFIG, draftFromCharacter, emptyDraft, emptyScenario, type CharacterDraft } from "@/lib/validation/character";
import { comparableDraft, storedChatSettings, storedDetails, storedImages, storedKeywordBooks, storedScenarios } from "./stored-draft";

/*
 * 제작 화면 초안 → characters 컬럼 값 (saveCharacter). 실행: pnpm test
 */

const draft = (over: Partial<CharacterDraft> = {}): CharacterDraft => ({
  ...emptyDraft(),
  name: "한서린",
  description: "소개",
  systemPrompt: "프롬프트",
  images: [
    { id: "i0", url: "/files/a.png", emotion: "기본", hidden: true },
    { id: "i1", url: "/files/b.png", emotion: "기쁨", hidden: true, code: "joy01" },
  ],
  scenarios: [{ ...emptyScenario("기본 설정"), id: "s0", situation: "상황", firstMessage: "대사", replySuggestions: ["안녕", "", ""] }],
  visibility: "public",
  categoryId: "romance",
  tags: ["순애"],
  recommendedModel: "deepseek-v4-flash",
  ...over,
});

describe("상세 정보 저장 형식", () => {
  it("빈 값은 빼고 새 형식 키만 남긴다", () => {
    const details = storedDetails({ info: " 에이스 ", height: "", jobs: [" ⚖️ 변호사 ", ""], likeTags: [], date: "3월 2일" });
    assert.deepEqual(details, { info: "에이스", jobs: ["⚖️ 변호사"], date: "3월 2일" });
  });

  it("날짜·장소는 시작 설정마다 제 값을 넣고, 빈 추천 답변은 버린다", () => {
    const scenarios = storedScenarios(
      [
        { ...emptyScenario("기본"), id: "a", date: " 3월 2일 오후 ", location: "회의실", replySuggestions: ["안녕", " ", ""] },
        { ...emptyScenario("추가"), id: "b", date: "밤 11시", location: "옥상" },
      ],
      { date: "예전 날짜", location: "예전 장소" },
    );
    assert.deepEqual(
      scenarios.map((s) => [s.id, s.date, s.location]),
      [
        ["a", "3월 2일 오후", "회의실"],
        ["b", "밤 11시", "옥상"],
      ],
    );
    assert.deepEqual(scenarios[0].replySuggestions, ["안녕"]);
    assert.deepEqual(storedScenarios([emptyScenario("x")], {})[0].date, "");
  });

  it("날짜·장소 키가 없는 예전 화면의 초안만 상세 정보 값으로 채우고, 비워 둔 칸은 덮어쓰지 않는다", () => {
    const legacy = { ...emptyScenario("예전"), id: "old" };
    delete legacy.date;
    delete legacy.location;
    const cleared = { ...emptyScenario("비움"), id: "cleared", date: "", location: "" };
    const scenarios = storedScenarios([legacy, cleared], { date: "6월 12일", location: "서점" });
    assert.deepEqual(
      scenarios.map((s) => [s.id, s.date, s.location]),
      [
        ["old", "6월 12일", "서점"],
        ["cleared", "", ""],
      ],
    );
  });

  it("상세 정보의 날짜·장소는 기본 시작 설정 값을 따른다 (이전 코드 호환)", () => {
    assert.deepEqual(storedDetails({ info: "정보", date: "예전", location: "예전 장소" }, { date: "3월 2일", location: "" }), {
      info: "정보",
      date: "3월 2일",
    });
  });
});

describe("이미지·로어북·채팅 설정 저장 형식", () => {
  it("대표 이미지는 표지 감정·공개로 두고, 코드가 없는 이미지에 코드를 붙인다", () => {
    const images = storedImages(draft().images);
    assert.equal(images[0].emotion, COVER_LABEL);
    assert.equal(images[0].hidden, undefined);
    assert.match(images[0].code ?? "", /^[a-z0-9]{5}$/);
    assert.deepEqual(images[1], { id: "i1", url: "/files/b.png", emotion: "기쁨", hidden: true, code: "joy01" });
  });

  it("로어북 제목이 비면 제목 키를 넣지 않는다", () => {
    assert.deepEqual(storedKeywordBooks([{ id: "k", title: "", keywords: ["키"], content: "내용" }]), [{ id: "k", keywords: ["키"], content: "내용" }]);
  });

  it("채팅 설정은 권장 출력량·로어북 적용 개수만 남긴다", () => {
    const legacy = { modelConfig: DEFAULT_MODEL_CONFIG, lorebookMax: 7, outputLevel: 3, storyMode: true } as CharacterDraft["chatSettings"];
    assert.deepEqual(storedChatSettings(legacy), { modelConfig: DEFAULT_MODEL_CONFIG, lorebookMax: 7 });
    assert.deepEqual(storedChatSettings({}), {});
  });
});

describe("수정 등록 비교용 초안", () => {
  it("DB에서 읽은 값(jsonb 키 순서가 바뀜)과 화면 초안을 같게 본다", () => {
    const edited = draft({ details: { jobs: ["⚖️ 변호사"], info: "에이스" } });
    // 저장된 캐릭터 → draftFromCharacter. jsonb는 키를 길이·글자 순으로 다시 늘어놓는다.
    const saved = draftFromCharacter({
      ...edited,
      systemTemplate: edited.systemTemplate,
      details: { jobs: ["⚖️ 변호사"], info: "에이스" },
      images: storedImages(edited.images).map((i) => JSON.parse(JSON.stringify(i, Object.keys(i).sort()))),
      scenarios: storedScenarios(edited.scenarios, edited.details),
      keywordBooks: [],
      chatSettings: {
        modelConfig: { thinkingLevel: "low", outputLevel: 1, models: [], mode: "bulk" },
        lorebookMax: edited.chatSettings.lorebookMax,
        prioritizeUserKeywords: edited.chatSettings.prioritizeUserKeywords,
      },
      tags: edited.tags,
    });
    const after = { ...edited, images: storedImages(edited.images).map((i, index) => ({ ...i, emotion: index === 0 ? "기본" : i.emotion })) };
    assert.deepEqual(changedFields(comparableDraft(saved), comparableDraft(after)), []);
  });

  it("시작 설정의 날짜·장소를 바꾸면 상세 정보가 아니라 시작 날짜·장소·추가 시작 설정으로 본다", () => {
    const before = draft({
      details: { info: "정보", date: "예전 날짜" },
      scenarios: [
        { ...emptyScenario("기본"), id: "s0", situation: "상황", firstMessage: "대사", date: "3월 2일" },
        { ...emptyScenario("추가"), id: "s1", situation: "상황", firstMessage: "대사", location: "옥상" },
      ],
    });
    const after = draft({
      ...before,
      scenarios: [
        { ...before.scenarios[0], date: "3월 3일" },
        { ...before.scenarios[1], location: "교실" },
      ],
    });
    assert.deepEqual(changedFields(comparableDraft(before), comparableDraft(after)), ["initialStart", "startingScenarios"]);
    assert.deepEqual(changedFields(comparableDraft(before), comparableDraft({ ...before, details: { info: "정보" } })), []);
  });
});
