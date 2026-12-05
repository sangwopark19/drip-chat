import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { KEYWORD_BOOKS_MAX } from "@/lib/config";
import { changedFields, draftFromCharacter, draftFromUnknown, emptyDraft, UPDATE_FIELD_LABELS } from "@/lib/validation/character";
import {
  checkWorldInput,
  editableWorldBooks,
  sharesWorldPublicly,
  storedWorldBooks,
  worldContentChanged,
  WORLD_NAME_MAX,
  WORLD_PROMPT_MAX,
  WORLDS_MAX,
} from "./shared";

/* 세계관 입력 한도·검사, 세계관 수정을 심사하게 만드는 작품 기준, 작품 초안의 세계관 연결(worldId) */

const book = (n: number, over: Partial<{ title: string; keywords: string[]; content: string }> = {}) => ({
  id: `b${n}`,
  title: `항목 ${n}`,
  keywords: [`키워드${n}`],
  content: `내용 ${n}`,
  ...over,
});

describe("세계관 입력 검사", () => {
  test("한도: 세계관 20개 · 이름 30자 · 설정 5,000자", () => {
    assert.equal(WORLDS_MAX, 20);
    assert.equal(WORLD_NAME_MAX, 30);
    assert.equal(WORLD_PROMPT_MAX, 5_000);
  });

  test("이름은 앞뒤 공백·줄바꿈을 정리하고 30자까지 받는다", () => {
    const ok = checkWorldInput({ name: "  아스테리아\n  대륙 ", prompt: "설정", keywordBooks: [] });
    assert.ok(ok.ok);
    assert.equal(ok.data.name, "아스테리아 대륙");
    assert.ok(checkWorldInput({ name: "가".repeat(30), prompt: "설정", keywordBooks: [] }).ok);
    const long = checkWorldInput({ name: "가".repeat(31), prompt: "설정", keywordBooks: [] });
    assert.ok(!long.ok);
    assert.match(long.message, /세계관 이름: 최대 30자/);
    const blank = checkWorldInput({ name: " \n ", prompt: "설정", keywordBooks: [] });
    assert.ok(!blank.ok);
    assert.equal(blank.message, "세계관 이름을 입력해 주세요");
  });

  test("세계관 설정은 5,000자까지 받는다 (작품 프롬프트 한도와 별도)", () => {
    const max = checkWorldInput({ name: "세계", prompt: "가".repeat(5_000), keywordBooks: [] });
    assert.ok(max.ok);
    assert.equal(max.data.prompt.length, 5_000);
    const over = checkWorldInput({ name: "세계", prompt: "가".repeat(5_001), keywordBooks: [] });
    assert.ok(!over.ok);
    assert.match(over.message, /세계관 설정: 최대 5,000자/);
    assert.deepEqual(over.problems.map((p) => p.tab), ["details"]);
  });

  test("로어북은 작품과 같은 한도다: 100개 · 제목 20자 · 키워드 5개×20자 · 내용 500자", () => {
    const full = Array.from({ length: KEYWORD_BOOKS_MAX }, (_, i) => book(i));
    assert.ok(checkWorldInput({ name: "세계", prompt: "", keywordBooks: full }).ok);
    const tooMany = checkWorldInput({ name: "세계", prompt: "", keywordBooks: [...full, book(100)] });
    assert.ok(!tooMany.ok);
    assert.match(tooMany.message, /최대 100개/);

    assert.ok(checkWorldInput({ name: "세계", prompt: "", keywordBooks: [book(1, { content: "가".repeat(500) })] }).ok);
    const cases: [Partial<{ title: string; keywords: string[]; content: string }>, RegExp][] = [
      [{ content: "가".repeat(501) }, /최대 500자/],
      [{ title: "가".repeat(21) }, /최대 20자/],
      [{ keywords: ["1", "2", "3", "4", "5", "6"] }, /최대 5개/],
      [{ keywords: ["가".repeat(21)] }, /20자/],
    ];
    for (const [over, message] of cases) {
      const result = checkWorldInput({ name: "세계", prompt: "", keywordBooks: [book(1), book(2, over)] });
      assert.ok(!result.ok, JSON.stringify(over));
      assert.match(result.message, message);
      // 로어북 편집기가 그 항목을 표시하도록 탭과 순서를 함께 돌려준다.
      assert.deepEqual([result.problems[0].tab, result.problems[0].index], ["keyword", 1]);
    }
  });

  test("빈 로어북은 버리고, 쓰다 만 항목은 제목·내용·키워드를 모두 요구한다", () => {
    const pruned = checkWorldInput({
      name: "세계",
      prompt: "설정",
      keywordBooks: [book(1), { id: "empty", title: "로어북 2", keywords: [], content: "  " }, book(3)],
    });
    assert.ok(pruned.ok);
    assert.deepEqual(pruned.data.keywordBooks.map((b) => b.id), ["b1", "b3"]);

    const partial = checkWorldInput({
      name: "세계",
      prompt: "설정",
      keywordBooks: [
        book(1),
        { id: "empty", title: "", keywords: [], content: "" },
        book(2, { title: " " }),
        book(3, { keywords: [] }),
        book(4, { content: "" }),
      ],
    });
    assert.ok(!partial.ok);
    assert.equal(partial.message, "세계관 로어북의 필수 항목을 입력해 주세요");
    // 화면의 목록 순서(빈 항목 포함) 그대로 표시한다.
    assert.deepEqual(
      partial.problems.map((p) => [p.tab, p.index, p.field]),
      [["keyword", 2, "lorebookTitle"], ["keyword", 3, "lorebookKeywords"], ["keyword", 4, "lorebookContent"]],
    );
  });

  test("설정 글도 로어북도 없는 세계관은 저장하지 않는다. 로어북만 있는 세계관은 된다", () => {
    const empty = checkWorldInput({ name: "세계", prompt: "  ", keywordBooks: [{ id: "e", title: "로어북 1", keywords: [], content: "" }] });
    assert.ok(!empty.ok);
    assert.equal(empty.message, "세계관 설정이나 로어북을 하나 이상 입력해 주세요");
    assert.ok(checkWorldInput({ name: "세계", prompt: "", keywordBooks: [book(1)] }).ok);
  });

  test("모양이 다른 입력은 받지 않는다", () => {
    for (const input of [null, "세계", { name: "세계" }, { name: "세계", prompt: 1, keywordBooks: [] }, { name: "세계", prompt: "", keywordBooks: "x" }]) {
      assert.ok(!checkWorldInput(input).ok, JSON.stringify(input));
    }
  });
});

describe("세계관 내용 비교", () => {
  const before = { name: "세계", prompt: "설정", keywordBooks: storedWorldBooks([book(1), book(2)]) };

  test("이름·설정 글·로어북 내용과 순서가 바뀌면 바뀐 것이다", () => {
    assert.equal(worldContentChanged(before, { ...before }), false);
    assert.equal(worldContentChanged(before, { ...before, name: "다른 세계" }), true);
    assert.equal(worldContentChanged(before, { ...before, prompt: "설정." }), true);
    assert.equal(worldContentChanged(before, { ...before, keywordBooks: storedWorldBooks([book(2), book(1)]) }), true);
    assert.equal(worldContentChanged(before, { ...before, keywordBooks: storedWorldBooks([book(1), book(2, { content: "고친 내용" })]) }), true);
    assert.equal(worldContentChanged(before, { ...before, keywordBooks: storedWorldBooks([book(1)]) }), true);
  });

  test("로어북 ID만 다르면(다시 불러온 같은 내용) 바뀌지 않은 것이다", () => {
    const reissued = before.keywordBooks.map((b, i) => ({ ...b, id: `new-${i}` }));
    assert.equal(worldContentChanged(before, { ...before, keywordBooks: reissued }), false);
  });

  test("저장 모양과 편집 모양을 오가도 내용이 같다", () => {
    const stored = storedWorldBooks([book(1), book(2, { title: "" })]);
    assert.deepEqual(stored[1], { id: "b2", keywords: ["키워드2"], content: "내용 2" }, "빈 제목은 저장하지 않는다");
    assert.deepEqual(editableWorldBooks(stored).map((b) => b.title), ["항목 1", "로어북 2"]);
  });
});

describe("세계관 수정을 심사하게 만드는 작품", () => {
  const work = (over: Partial<{ status: string; visibility: string; reviewStatus: string }>) => ({
    status: "published",
    visibility: "public",
    reviewStatus: "approved",
    ...over,
  });

  test("공개·링크 공개로 등록한 작품에 연결한 세계관만 다른 사람에게 닿는다", () => {
    assert.equal(sharesWorldPublicly(work({})), true);
    assert.equal(sharesWorldPublicly(work({ visibility: "link" })), true);
    assert.equal(sharesWorldPublicly(work({ reviewStatus: "pending" })), true);
    assert.equal(sharesWorldPublicly(work({ visibility: "private" })), false);
    assert.equal(sharesWorldPublicly(work({ status: "draft" })), false);
    assert.equal(sharesWorldPublicly(work({ status: "deleted" })), false);
  });

  test("반려된 작품은 다른 사람에게 보이지 않아 세지 않는다", () => {
    assert.equal(sharesWorldPublicly(work({ reviewStatus: "rejected" })), false);
  });
});

describe("작품 초안의 세계관 연결", () => {
  const WORLD = "0b0f6f0e-3c4f-4d6e-9a53-7f1f6a1f0a11";

  test("새 초안과 세계관 기능 이전의 임시 저장은 연결이 없다", () => {
    assert.equal(emptyDraft().worldId, null);
    const { worldId: _omit, ...old } = emptyDraft();
    void _omit;
    assert.equal(draftFromUnknown(old).worldId, null);
    assert.equal(draftFromUnknown({ ...old, worldId: "아님" }).worldId, null, "모양이 틀린 값은 버린다");
    assert.equal(draftFromUnknown({ ...old, worldId: WORLD }).worldId, WORLD);
  });

  test("저장된 작품의 연결을 초안으로 읽는다 (캐릭터 불러오기·복제가 연결을 그대로 가져간다)", () => {
    const { worldId: _omit, ...fields } = emptyDraft();
    void _omit;
    const source = { ...fields, visibility: "private", scenarios: fields.scenarios.map((s) => ({ ...s, date: "", location: "" })) };
    assert.equal(draftFromCharacter({ ...source, worldId: WORLD }).worldId, WORLD);
    assert.equal(draftFromCharacter({ ...source, worldId: null }).worldId, null);
    assert.equal(draftFromCharacter(source).worldId, null);
  });

  test("세계관 연결을 바꾸면 수정 등록의 바뀐 항목에 '세계관 연결'이 나온다", () => {
    const before = emptyDraft();
    assert.deepEqual(changedFields(before, { ...before, worldId: WORLD }), ["world"]);
    assert.deepEqual(changedFields({ ...before, worldId: WORLD }, before), ["world"]);
    assert.deepEqual(changedFields({ ...before, worldId: WORLD }, { ...before, worldId: WORLD }), []);
    assert.equal(UPDATE_FIELD_LABELS.world, "세계관 연결");
  });
});
