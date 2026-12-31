import assert from "node:assert/strict";
import { it } from "node:test";
import { emptyCastMember, emptyDraft, emptyKeywordBook, emptyScenario } from "@/lib/validation/character";
import { problemTarget, reveal } from "./problem-target";

it("복수의 등장인물·로어북·이미지는 필드 번호를 현재 순서의 고유 ID로 바꾼다", () => {
  const draft = emptyDraft();
  draft.cast = [emptyCastMember(), emptyCastMember()];
  draft.keywordBooks = [emptyKeywordBook(0), emptyKeywordBook(1)];
  draft.images = ["face", "smile"].map(id => ({ id, url: "/files/" + id + ".webp", code: id, emotion: "" }));
  const problem = { index: 1, message: "확인 필요" };
  assert.equal(problemTarget({ ...problem, tab: "asset", field: "emotion" }, draft), "asset-emotion-smile");
  assert.equal(problemTarget({ ...problem, tab: "cast", field: "castName" }, draft), "cast-name-" + draft.cast[1].id);
  const book = draft.keywordBooks[0];
  draft.keywordBooks.reverse();
  assert.equal(problemTarget({ ...problem, tab: "keyword", field: "lorebookContent" }, draft), "lore-content-" + book.id);
});

it("시작 설정은 선택 후 현재 입력란으로 이동하고 필드가 없는 알림은 탭 안내를 사용한다", () => {
  const draft = emptyDraft();
  draft.scenarios.push(emptyScenario());
  assert.equal(problemTarget({ tab: "start", index: 1, field: "firstMessage", message: "" }, draft), "scenario-first-message");
  assert.equal(problemTarget({ tab: "profile", message: "" }, draft), undefined);
});

it("접힌 묶음 안의 칸으로 갈 때 바깥 묶음까지 모두 펼치고, 원래 열려 있던 묶음은 돌려주지 않는다", () => {
  type Box = { open: boolean; parentElement: { closest: () => Box | null } | null };
  const box = (open: boolean, parent: Box | null): Box => ({ open, parentElement: { closest: () => parent } });
  const outer = box(false, null);
  const middle = box(true, outer);
  const inner = box(false, middle);
  const field = { closest: () => inner } as unknown as Element;
  assert.deepEqual(reveal(field), [inner, outer]);
  assert.deepEqual([inner.open, middle.open, outer.open], [true, true, true]);
  assert.deepEqual(reveal(field), []);
  assert.deepEqual(reveal({ closest: () => null } as unknown as Element), []);
});
