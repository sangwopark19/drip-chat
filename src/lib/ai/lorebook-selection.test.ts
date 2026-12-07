import assert from "node:assert/strict";
import { it } from "node:test";
import { buildTurnContext, selectLorebook, type PromptTurn } from "@/lib/ai/prompt";
import { lorebookExtraCost } from "@/lib/chat/pricing";
import { reviewText } from "@/lib/review";

const books = Array.from({ length: 100 }, (_, i) => ({
  id: String(i), title: `장소 ${i}`, keywords: [`방${String(i).padStart(3, "0")}`], content: `장소 ${i}의 이야기`,
}));
const history: PromptTurn[] = [
  { role: "assistant", content: "방000 방001 방002 방003 방004" },
  { role: "user", content: "방099에 가자" },
];

it("새 사용자 입력 우선순위와 기존 목록 순서를 구분하고, 표시한 항목으로 문맥과 요금을 계산한다", () => {
  const old = selectLorebook(books, history, 5);
  const prioritized = selectLorebook(books, history, 5, true);
  assert.deepEqual(old.applied, books.slice(0, 5));
  assert.deepEqual(prioritized.applied, [books[99], ...books.slice(0, 4)]);
  assert.deepEqual(prioritized.trace[0], { title: "장소 99", keyword: "방099", direct: true, applied: true });
  assert.equal(prioritized.trace.at(-1)?.applied, false);
  const context = buildTurnContext({ keywordBooks: books, history, names: { user: "독자", char: "이야기" }, appliedLore: prioritized.applied });
  assert.ok(context.includes(books[99].content));
  assert.ok(!context.includes(books[4].content));
  assert.equal(lorebookExtraCost(prioritized.applied.length), 0);
  assert.equal(lorebookExtraCost(selectLorebook(books, history, 15, true).applied.length), 3);
});

it("공개 등록 심사가 1만 자 프롬프트와 100번째 로어북의 끝까지 포함한다", () => {
  const prompt = "가".repeat(9999) + "끝";
  const keywordBooks = books.map(b => ({ ...b, content: "나".repeat(496) + b.id.padStart(4, "0") }));
  const input = reviewText({ name: "작품", details: {}, description: "", scenarios: [], keywordBooks, systemPrompt: prompt, creatorComment: "", isAdult: false, chatSettings: {} });
  assert.ok(input.includes(prompt));
  assert.ok(input.includes(keywordBooks[99].content));
  assert.ok(input.includes(keywordBooks[99].keywords[0]));
});
