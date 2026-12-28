import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { parseReplySuggestions, replySuggestionInstruction } from "@/lib/ai/reply-suggestions";
import { chatRoster } from "@/lib/cast-format";

// 테스트 문장은 모두 새로 지은 것이다 (실제 대화가 아니다).
const parse = (text: string, truncated = false) =>
  parseReplySuggestions(text, { userName: "하린", roster: chatRoster([{ name: "민재", aliases: ["회장"] }], "도윤", "하린"), truncated });

describe("추천 답장: 지시문", () => {
  it("번호 붙인 세 줄을 요구하고 JSON은 요구하지 않는다", () => {
    const text = replySuggestionInstruction("하린");
    assert.ok(text.includes("하린이 다음에"));
    assert.match(text, /\n1\. .*\n2\. .*\n3\. /);
    assert.doesNotMatch(text, /JSON/i);
  });
});

describe("추천 답장: 번호 붙인 줄", () => {
  it("대사에 어떤 따옴표가 있어도 세 줄을 그대로 읽는다", () => {
    assert.deepEqual(parse('1. *고개를 끄덕인다* "그래, 같이 가자."\n2. “우산은 챙겼어?”\n3. *창문을 연다* 비 냄새 난다.'), [
      '*고개를 끄덕인다* "그래, 같이 가자."',
      "“우산은 챙겼어?”",
      "*창문을 연다* 비 냄새 난다.",
    ]);
  });

  it("앞뒤 설명과 코드 블록·생각 태그는 버리고, 답변 안의 줄바꿈은 한 줄로 잇는다", () => {
    assert.deepEqual(parse("<think>1. 음</think>\n```\n추천 답변입니다.\n\n1) *일어난다*\n먼저 나갈게.\n\n2) 왜 웃어?\n3) *손을 내민다* 잡아.\n\n필요하면 더 써 드릴게요.\n```"), [
      "*일어난다* 먼저 나갈게.",
      "왜 웃어?",
      "*손을 내민다* 잡아.",
    ]);
  });

  it("화자 표시·이름·방향 이름은 화면에 내보내지 않는다", () => {
    assert.deepEqual(parse('1. @하린@ "좋아."\n2. *돌아본다* @회장@ 방금 뭐라고 했어?\n3. @점원@ 계산할게요.'), [
      '"좋아."',
      "*돌아본다* 방금 뭐라고 했어?",
      "계산할게요.",
    ]);
    assert.deepEqual(parse("1. 호응: 나도 그래.\n2. (질문) 언제부터?\n3. 하린: *뛰어간다* 잡아 봐!"), ["나도 그래.", "언제부터?", "*뛰어간다* 잡아 봐!"]);
    assert.deepEqual(parse("1. 질문 하나 해도 돼?"), ["질문 하나 해도 돼?"]);
  });

  it("셋보다 적으면 읽은 만큼, 많으면 셋만 돌려준다", () => {
    assert.deepEqual(parse("1. 응.\n2.\n"), ["응."]);
    assert.equal(parse("1. 가\n2. 나\n3. 다\n4. 라").length, 3);
  });

  it("길이 한도에서 잘린 응답은 끝맺지 못한 마지막 답변을 뺀다", () => {
    assert.deepEqual(parse("1. 응, 알겠어.\n2. *천천히 다가", true), ["응, 알겠어."]);
    assert.deepEqual(parse("1. *천천히 다가", true), []);
  });
});

describe("추천 답장: JSON 배열로 온 응답", () => {
  /** 2026-12 운영에서 /api/chat/suggest를 502로 만든 세 가지 형식 오류 */
  const broken: { name: string; text: string; error: RegExp; expected: string[] }[] = [
    {
      name: "대사의 큰따옴표를 이스케이프하지 않음",
      text: '[\n  "*고개를 끄덕인다* "그래, 같이 가자."",\n  "*우산을 편다* "비 오는데 괜찮아?"",\n  "*문을 박차고 나간다* "먼저 간다!""\n]',
      error: /Expected ',' or '\]' after array element/,
      expected: ['*고개를 끄덕인다* "그래, 같이 가자."', '*우산을 편다* "비 오는데 괜찮아?"', '*문을 박차고 나간다* "먼저 간다!"'],
    },
    {
      name: "문자열 안에 실제 줄바꿈이 있음",
      text: '[\n  "응, 나도 그렇게 생각해.",\n  "그건 언제 정한 거야?",\n  "*벌떡 일어난다*\n지금 당장 가 보자!"\n]',
      error: /Bad control character in string literal/,
      expected: ["응, 나도 그렇게 생각해.", "그건 언제 정한 거야?", "*벌떡 일어난다* 지금 당장 가 보자!"],
    },
    {
      name: "둥근 따옴표로 문자열을 감쌈",
      text: '[\n  "*웃는다* 그럴 줄 알았어.",\n  “근데 그 가방은 누구 거야?”,\n  “*가방을 집어 든다* 열어 봐도 되지?”\n]',
      error: /Unexpected token '“'/,
      expected: ["*웃는다* 그럴 줄 알았어.", "근데 그 가방은 누구 거야?", "*가방을 집어 든다* 열어 봐도 되지?"],
    },
  ];
  for (const { name, text, error, expected } of broken) {
    it(`${name}: JSON.parse는 실패하지만 세 답변을 모두 읽는다`, () => {
      assert.throws(() => JSON.parse(text), error);
      assert.deepEqual(parse(text), expected);
    });
  }

  it("올바른 JSON은 그대로 읽는다", () => {
    assert.deepEqual(parse(JSON.stringify(['*웃는다* "그래."', "“응”, “아니” 중에 골라.", "가자."])), ['*웃는다* "그래."', "“응”, “아니” 중에 골라.", "가자."]);
    assert.deepEqual(parse('```json\n{"suggestions": ["가자.", "왜?", 3]}\n```'), ["가자.", "왜?"]);
  });

  it("따옴표를 하나 빠뜨리거나 한 줄로 이어 써도 짝을 맞춘다", () => {
    assert.deepEqual(parse('[\n  "*웃는다* "그래.",\n  "좋아." *손뼉을 친다*",\n  "가자." *일어난다*\n]'), ['*웃는다* "그래."', '"좋아." *손뼉을 친다*', '"가자." *일어난다*']);
    assert.deepEqual(parse('["*웃는다* "그래."", "정말?", "*뛴다* \\"잡아 봐!\\""]'), ['*웃는다* "그래."', "정말?", '*뛴다* "잡아 봐!"']);
    assert.deepEqual(parse('[\n  "가자."\n  "왜?"\n  "잠깐만."\n]'), ["가자.", "왜?", "잠깐만."]);
  });

  it("마지막 항목에 닫는 따옴표가 없어도 배열 기호는 남기지 않는다", () => {
    assert.deepEqual(parse('[\n  "가자.",\n  "왜?",\n  "좋아." *일어난다*\n]'), ["가자.", "왜?", '"좋아." *일어난다*']);
  });

  it("따옴표 짝이 끝내 맞지 않는 항목만 버린다", () => {
    assert.deepEqual(parse('[\n  "그래" 알겠" 어" 응,\n  "정말?",\n  "가자."\n]'), ["정말?", "가자."]);
  });

  it("중간에 잘린 배열은 끝난 항목만 읽는다", () => {
    assert.deepEqual(parse('[\n  "[속삭임] 가자.",\n  "왜?",\n  "*천천히 다가', true), ["[속삭임] 가자.", "왜?"]);
  });

  it("화자 표시는 JSON 안에서도 뺀다", () => {
    assert.deepEqual(parse('[\n  "@하린@ "그래."",\n  "@하린@ 정말?"\n]'), ['"그래."', "정말?"]);
  });
});

describe("추천 답장: 형식을 지키지 않은 응답", () => {
  it("번호 없이 세 줄만 쓴 응답은 받는다", () => {
    assert.deepEqual(parse('*웃는다* 그래.\n\n정말? [귓속말]\n\n"가자."'), ["*웃는다* 그래.", "정말? [귓속말]", "가자."]);
  });

  it("거절·설명 글이나 다른 모양의 JSON은 답변으로 내보내지 않는다", () => {
    for (const text of ["", "죄송하지만 이 요청은 도와드릴 수 없어요.", '[{"text": "가자."},\n{"text": "왜?"},\n{"text": "응."}]', '{\n"a": "가자."\n}', "[]"]) {
      assert.deepEqual(parse(text), [], text);
    }
  });
});
