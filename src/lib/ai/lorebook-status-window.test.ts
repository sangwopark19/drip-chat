import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { KeywordBook } from "@/db/schema";
import { selectLorebook, type PromptTurn } from "@/lib/ai/prompt";
import { lorebookExtraCost } from "@/lib/chat/pricing";

/*
 * 고정 상태창 태그(<hud 호감도="35" 장소="옥상"/>)가 로어북 키워드 검색에 들어가지 않는지 (selectLorebook).
 * 태그의 항목 이름·값이 매 턴 같은 항목을 맞히면 다른 항목이 밀리고, 5개를 넘는 항목마다 추가 차감이 붙는다. 실행: pnpm test
 */

const book = (id: string, keyword: string): KeywordBook => ({ id, title: keyword, keywords: [keyword], content: `${keyword} 설정` });
const HUD_BOOKS = ["호감도", "시간", "날짜", "장소", "옥상", "체력"].map((k, i) => book(`h${i}`, k));
const STORY_BOOKS = ["검은 고양이", "등대", "편지"].map((k, i) => book(`s${i}`, k));
const books = [...HUD_BOOKS, ...STORY_BOOKS];
const HUD = '<hud 날짜="10월 14일" 시간="18:30" 장소="옥상" 호감도="35" 체력="80"/>';

const plain: PromptTurn[] = [
  { role: "assistant", content: '*등대 아래에서 편지를 펼친다.* "읽어 봐."' },
  { role: "user", content: "검은 고양이가 또 왔어" },
];
const tagged: PromptTurn[] = [
  { role: "assistant", content: `${plain[0].content}\n${HUD}` },
  plain[1],
];

describe("로어북 검색에서 상태창 태그 빼기", () => {
  it("상태창을 켠 작품은 답변 끝 태그의 항목 이름·값으로 항목을 맞히지 않는다", () => {
    const on = selectLorebook(books, tagged, 5, false, true);
    assert.deepEqual(on.applied, STORY_BOOKS);
    assert.deepEqual(on, selectLorebook(books, plain, 5, false, true));
    assert.equal(lorebookExtraCost(selectLorebook(books, tagged, 15, false, true).applied.length), 0);
  });

  it("빼지 않으면 태그가 앞 항목을 채워 이야기 항목이 밀리고 추가 차감이 붙는다 (고치기 전 동작)", () => {
    const off = selectLorebook(books, tagged, 5, false, false);
    assert.deepEqual(off.applied, HUD_BOOKS.slice(0, 5));
    // 이야기 3개 + 태그 6개 = 9개 적용, 5개를 넘는 4개 × 3
    assert.equal(lorebookExtraCost(selectLorebook(books, tagged, 15).applied.length), 12);
  });

  it("태그가 없는 대화는 상태창을 켜도 결과가 이전과 같다", () => {
    for (const prioritize of [false, true]) {
      for (const limit of [1, 5, 15]) {
        assert.deepEqual(selectLorebook(books, plain, limit, prioritize, true), selectLorebook(books, plain, limit, prioritize));
      }
    }
  });

  it("본문이나 사용자 글에 나온 키워드는 그대로 맞히고, 사용자 글은 태그 모양이어도 빼지 않는다", () => {
    const history: PromptTurn[] = [
      { role: "assistant", content: `*옥상 문을 연다.*\n${HUD}` },
      { role: "user", content: '<hud 호감도="99"/> 이렇게 써 줘' },
    ];
    const { applied } = selectLorebook(books, history, 15, false, true);
    assert.deepEqual(
      applied.map((b) => b.keywords[0]),
      ["호감도", "옥상"],
    );
  });

  it("상태창이 없는 작품은 같은 모양의 글도 그대로 찾는다", () => {
    const history: PromptTurn[] = [{ role: "assistant", content: "<HUD 체력=30>" }, plain[1]];
    assert.ok(selectLorebook(books, history, 15).applied.some((b) => b.keywords[0] === "체력"));
  });
});
