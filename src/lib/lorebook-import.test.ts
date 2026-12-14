import assert from "node:assert/strict";
import { it } from "node:test";
import { previewLorebookImport, reviewLorebooks } from "@/lib/lorebook-import";

it("표와 CSV의 열 순서, 쉼표, 따옴표와 본문 줄바꿈을 보존한다", () => {
  const csv = '\uFEFF본문,키워드,제목\r\n"첫 줄, ""대사""\n둘째 줄",서고|기록실,기록실';
  const expected = { title: "기록실", keywords: ["서고", "기록실"], content: '첫 줄, "대사"\n둘째 줄' };
  assert.deepEqual(previewLorebookImport(csv, 1), { books: [expected], errors: [] });
  assert.equal(previewLorebookImport("[인물] 서윤\t서윤\t원고 작가", 1).books[0]?.title, "[인물] 서윤");
  assert.deepEqual(previewLorebookImport("기록실\t서고|기록실\t서가", 1).books[0]?.keywords, expected.keywords);
});

it("내보낸 JSON에서 원래 순서대로 100개를 읽고, 초과·빈 값·잘못된 행을 알린다", () => {
  const books = Array.from({ length: 100 }, (_, i) => ({ title: `순서${i}`, keywords: ["키"], content: "글".repeat(500) }));
  const source = JSON.stringify({ character: { keywordBooks: books } });
  assert.deepEqual(previewLorebookImport(source, 100), { books, errors: [] });
  assert.match(previewLorebookImport(source, 99).errors[0], /남은 자리는 99개/);
  assert.match(previewLorebookImport(JSON.stringify([{ ...books[0], content: "글".repeat(501) }]), 1).errors[0], /500자/);
  assert.match(previewLorebookImport("제목\t\t본문", 1).errors[0], /키워드/);
  assert.ok(previewLorebookImport("제목,키워드,본문,조건\n장소,장소,기록,야간", 1).errors.length);
  assert.match(previewLorebookImport(JSON.stringify([{ ...books[0], priority: 9 }]), 1).errors[0], /priority/);
  assert.ok(previewLorebookImport('제목,키워드,본문\n"미완성', 1).errors.length);
});

it("정상·중복·초과·확인 필요가 섞여도 항목별 결과와 순서를 유지한다", () => {
  const text = ["기존,달,본문", "신규,밤,새 글", "신규,별,다른 글", "길이,별," + "글".repeat(501), "오류,두 열", "다음,숲,숲길"].join("\n");
  const { rows, errors } = reviewLorebooks(text, [{ title: "기존" }]);
  assert.deepEqual(errors, []);
  assert.deepEqual(rows.map(r => r.status), ["중복", "가져올 수 있음", "중복", "길이 초과", "확인 필요", "가져올 수 있음"]);
  assert.deepEqual(rows.filter(r => r.status === "가져올 수 있음").map(r => r.book?.content), ["새 글", "숲길"]);
});
