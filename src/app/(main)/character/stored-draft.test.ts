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

  it("날짜·장소는 시작 상황마다 같은 값으로 넣고, 빈 추천 답변은 버린다", () => {
    const scenarios = storedScenarios(
      [
        { ...emptyScenario("기본"), id: "a", replySuggestions: ["안녕", " ", ""] },
        { ...emptyScenario("추가"), id: "b" },
      ],
      { date: "3월 2일 오후", location: "회의실" },
    );
    assert.deepEqual(
      scenarios.map((s) => [s.id, s.date, s.location]),
      [
        ["a", "3월 2일 오후", "회의실"],
        ["b", "3월 2일 오후", "회의실"],
      ],
    );
    assert.deepEqual(scenarios[0].replySuggestions, ["안녕"]);
    assert.deepEqual(storedScenarios([emptyScenario("x")], {})[0].date, "");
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
});
