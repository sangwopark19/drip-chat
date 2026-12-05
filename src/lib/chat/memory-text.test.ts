import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  CONTINUE_STORY_TURN,
  clipToChars,
  dropUnfinishedLine,
  fitMemoryBook,
  memoryBookInstruction,
  memoryQuery,
  summaryMaxTokens,
  summaryTargetChars,
} from "@/lib/chat/memory-text";

describe("summaryTargetChars", () => {
  it("상한의 70%를 100자 단위로 내려 요구한다", () => {
    assert.equal(summaryTargetChars(3000), 2100);
    assert.equal(summaryTargetChars(2000), 1400);
    assert.equal(summaryTargetChars(4000), 2800);
    assert.equal(summaryTargetChars(600), 400);
    assert.equal(summaryTargetChars(50), 100);
  });
});

describe("summaryMaxTokens", () => {
  it("상한 글자 수를 넘겨 써도 끊기지 않게 글자당 1.5토큰 + 300", () => {
    assert.equal(summaryMaxTokens(3000), 4800);
    assert.equal(summaryMaxTokens(4000), 6300);
  });
  it("짧은 요약도 예전 상한 1,200토큰 아래로 내리지 않는다", () => {
    assert.equal(summaryMaxTokens(600), 1200);
  });
});

describe("dropUnfinishedLine", () => {
  it("끊긴 마지막 줄을 뺀다", () => {
    assert.equal(dropUnfinishedLine("- 가나다\n- 라마바\n- 한결이 제주도"), "- 가나다\n- 라마바");
  });
  it("줄이 하나뿐이면 그대로 둔다", () => {
    assert.equal(dropUnfinishedLine("한 줄짜리 요약"), "한 줄짜리 요약");
  });
});

describe("clipToChars", () => {
  it("상한 안이면 앞뒤 공백만 정리한다", () => {
    assert.equal(clipToChars("  - 가\n- 나  ", 100), "- 가\n- 나");
  });
  it("넘치면 상한 안의 마지막 줄 끝에서 자른다", () => {
    const text = ["- 첫째 항목입니다", "- 둘째 항목입니다", "- 셋째 항목입니다"].join("\n");
    assert.equal(clipToChars(text, 25), "- 첫째 항목입니다\n- 둘째 항목입니다");
  });
  it("줄 끝이 앞쪽에만 있으면 문장 끝에서 자른다", () => {
    const text = "- 짧음\n유건이 한결에게 반지를 받았다. 한결이 유건을 곰돌이라고 부르기로 했다. 그리고 둘은";
    assert.equal(clipToChars(text, 50), "- 짧음\n유건이 한결에게 반지를 받았다. 한결이 유건을 곰돌이라고 부르기로 했다.");
  });
  it("자를 곳이 없으면 글자 수로 자른다", () => {
    assert.equal(clipToChars("가".repeat(30), 10), "가".repeat(10));
  });
});

describe("fitMemoryBook", () => {
  const book = [
    "## 고정 사실",
    "- 유건은 복숭아 알레르기가 있다.",
    "- 한결은 유건을 '곰돌이'라고 부른다.",
    "",
    "## 줄거리",
    "- 1. 도서관에서 다시 만났다.",
    "- 2. 운동화를 사러 갔다.",
    "- 3. 정동진 해돋이를 약속했다.",
    "- 4. 제주도 여행을 계획했다.",
  ].join("\n");

  it("상한 안이면 그대로 둔다", () => {
    assert.equal(fitMemoryBook(book, 1000), book);
  });

  it("넘치면 줄거리의 오래된 줄부터 빼고 고정 사실과 최근 사건은 남긴다", () => {
    const fitted = fitMemoryBook(book, book.length - 10);
    assert.ok(fitted.length <= book.length - 10);
    assert.match(fitted, /복숭아 알레르기/);
    assert.match(fitted, /곰돌이/);
    assert.match(fitted, /4\. 제주도 여행/);
    assert.doesNotMatch(fitted, /1\. 도서관/);
  });

  it("줄거리 뒤에 다른 부분이 있으면 그 부분도 남긴다", () => {
    const withTail = `${book}\n\n## 지금 상황\n- 두 사람은 카페에 있다.`;
    const fitted = fitMemoryBook(withTail, withTail.length - 15);
    assert.match(fitted, /## 지금 상황\n- 두 사람은 카페에 있다\.$/);
    assert.doesNotMatch(fitted, /1\. 도서관/);
  });

  it("줄거리 부분이 없으면 줄 끝에서 자른다", () => {
    const plain = "- 가나다라마바사\n- 아자차카타파하\n- 마지막 항목";
    assert.equal(fitMemoryBook(plain, 20), "- 가나다라마바사\n- 아자차카타파하");
  });

  it("줄거리를 다 빼도 넘치면 고정 사실을 줄 끝에서 자른다", () => {
    const fitted = fitMemoryBook(book, 30);
    assert.ok(fitted.length <= 30);
    assert.ok(fitted.startsWith("## 고정 사실\n- 유건은 복숭아"));
  });

  it("고정 사실이 길어도 합의한 순서와 보류 조건을 온전히 남긴다", () => {
    const agreements = [
      "## 합의와 제약",
      "- 두 사람은 장비 목록을 먼저 확인한 뒤 상자에 번호를 붙이기로 했다(진행 중).",
      "- 유건은 데모를 재생·삭제하지 않고 보류하기로 했다.",
    ].join("\n");
    const crowded = [
      "## 고정 사실",
      ...Array.from({ length: 12 }, (_, i) => `- 한결이 자주 가는 장소 ${i}는 동네 카페다.`),
      agreements,
      "## 줄거리",
      "- 한결은 케이블을 묶고 상자 테이프를 내려놓았다.",
    ].join("\n");
    const fitted = fitMemoryBook(crowded, agreements.length + 45);
    assert.ok(fitted.length <= agreements.length + 45);
    assert.ok(fitted.includes(agreements));
    assert.doesNotMatch(fitted, /테이프를 내려놓았다/);
  });

  it("줄거리 없이 요약이 넘쳐도 명시된 변경 순서와 완료 상태를 잘라내지 않는다", () => {
    const agreement = "## 합의와 제약\n- 유건은 순서를 장비 점검 → 목록 확인으로 바꿨고 두 단계는 완료됐다.";
    const crowded = `## 고정 사실\n${"- 한결이 자주 가는 곳은 도서관이다.\n".repeat(20)}\n${agreement}`;
    const fitted = fitMemoryBook(crowded, agreement.length + 40);
    assert.ok(fitted.length <= agreement.length + 40);
    assert.ok(fitted.includes(agreement));
  });
});

describe("memoryBookInstruction", () => {
  it("목표 글자 수와 상한, 고정 사실·줄거리 구분, 주어 규칙, 기존 메모리북을 담는다", () => {
    const text = memoryBookInstruction("- 기존 사실", 3000);
    assert.match(text, /2,100자 안팎\(최대 3,000자\)/);
    assert.match(text, /## 고정 사실/);
    assert.match(text, /## 줄거리/);
    assert.match(text, /누가 누구를 어떻게 부르는지/);
    assert.match(text, /사건은 고정 사실에 쓰지 않는다/);
    assert.match(text, /모든 문장에 주어를 쓴다/);
    assert.match(text, /\[기존 메모리북\]\n- 기존 사실$/);
  });
  it("기존 메모리북이 없으면 (없음)", () => {
    assert.match(memoryBookInstruction("  ", 3000), /\[기존 메모리북\]\n\(없음\)$/);
  });
});

describe("memoryQuery", () => {
  const longReply = `*유건이 커피를 내린다.* ${"장면 묘사 ".repeat(200)}"마지막 대사."`;

  it("마지막 사용자 메시지만 쓴다 (긴 캐릭터 답변이 질문을 덮지 않게)", () => {
    const turns = [
      { role: "user", content: "오늘 날씨 좋다" },
      { role: "assistant", content: longReply },
      { role: "user", content: "편의점에서 복숭아 아이스티 사 왔어. 하나 마실래?" },
    ];
    assert.equal(memoryQuery(turns), "편의점에서 복숭아 아이스티 사 왔어. 하나 마실래?");
  });

  it("사용자 메시지가 아주 짧으면 지금 장면(직전 답변 끝 300자)을 덧붙인다", () => {
    const turns = [
      { role: "assistant", content: longReply },
      { role: "user", content: "응" },
    ];
    const query = memoryQuery(turns);
    assert.ok(query.startsWith("응\n"));
    assert.ok(query.endsWith('"마지막 대사."'));
    assert.equal(query.length, "응\n".length + 300);
  });

  it("이어쓰기면 사용자 메시지 대신 지금 장면을 쓴다", () => {
    const turns = [
      { role: "user", content: "주말에 우리 늘 가던 카페 갈까?" },
      { role: "assistant", content: longReply },
      { role: "user", content: CONTINUE_STORY_TURN },
    ];
    const query = memoryQuery(turns);
    assert.ok(!query.includes("카페"));
    assert.ok(query.endsWith('"마지막 대사."'));
    assert.equal(query.length, 300);
  });

  it("긴 사용자 메시지는 앞 1,000자만 쓴다", () => {
    const turns = [{ role: "user", content: "가".repeat(1500) }];
    assert.equal(memoryQuery(turns).length, 1000);
  });

  it("직전 답변 끝의 고정 상태창 태그는 장면에 넣지 않는다", () => {
    const turns = [
      { role: "assistant", content: `${longReply}\n<hud 날짜="10월 14일 수요일" 시간="18:30" 호감도="35"/>` },
      { role: "user", content: "응" },
    ];
    const query = memoryQuery(turns, true);
    assert.ok(!query.includes("hud"));
    assert.ok(query.endsWith('"마지막 대사."'));
    assert.equal(query.length, "응\n".length + 300);
  });

  it("대화가 비어 있으면 빈 문자열", () => {
    assert.equal(memoryQuery([]), "");
  });
});
