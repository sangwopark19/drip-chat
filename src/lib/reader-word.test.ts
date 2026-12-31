import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { publicText } from "@/lib/character-intro";
import { fillOpening, fillPlaceholders } from "@/lib/chat-format";
import { READER_WORD_SINCE, readerLabel, roomReaderWord } from "@/lib/reader-word";

const at = (offset: number) => new Date(READER_WORD_SINCE.getTime() + offset);

describe("이름을 정하지 않은 독자를 부르는 말 (roomReaderWord)", () => {
  const word = (createdAt: Date, firstMessageAt: Date | null = null, adScene: string | null = null) =>
    roomReaderWord({ adScene, createdAt, firstMessageAt });

  it("기준 시각은 한국 시간 2027년 1월 1일 0시다", () => {
    assert.equal(READER_WORD_SINCE.toISOString(), "2026-12-31T15:00:00.000Z");
  });

  it("기준 시각부터 시작한 이야기만 '당신'이다", () => {
    assert.deepEqual([word(at(-1)), word(at(0)), word(at(1))], ["나", "당신", "당신"]);
  });

  it("방과 첫 메시지 가운데 이른 쪽을 시작으로 본다", () => {
    assert.equal(word(at(5), at(-1)), "나", "옛 방에서 분기한 방");
    assert.equal(word(at(-1), at(5)), "나", "옛 방에서 늦게 시작한 대화");
    assert.equal(word(at(0), at(5)), "당신");
  });

  it("광고 도입으로 연 방은 언제나 '나'다", () => {
    assert.equal(word(at(5), at(6), "wish"), "나");
  });
});

describe("내 말의 이름표 (readerLabel)", () => {
  it("이름을 정하지 않았을 때만 '나'다", () => {
    assert.equal(readerLabel({ name: "당신", source: "alias" }), "나");
    assert.equal(readerLabel({ name: "나", source: "alias" }), "나");
    assert.equal(readerLabel({ name: "", source: "alias" }), "나");
    assert.equal(readerLabel({ name: "선배", source: "alias" }), "선배");
    assert.equal(readerLabel({ name: "당신", source: "persona" }), "당신");
    assert.equal(readerLabel({ name: "민준", source: "default" }), "민준");
  });
});

describe("'당신'이 어색해지는 꼴 (fillPlaceholders)", () => {
  const fill = (text: string, user = "당신") => fillPlaceholders(text, { user, char: "차무겸" });

  it("조사를 받침에 맞춘다", () => {
    assert.equal(fill("{{char}}가 {{user}}가 검수한 교재를 넘긴다. \"{{user}}는 여기서 기다려.\""), "차무겸이 당신이 검수한 교재를 넘긴다. \"당신은 여기서 기다려.\"");
  });

  it("님과 씨를 떼고 씨 뒤의 조사를 다시 맞춘다", () => {
    assert.equal(fill("{{user}}님, {{user}} 님은 {{ USER }}님께"), "당신, 당신은 당신께");
    assert.equal(fill("{{user}} 씨, {{user}}씨는 {{user}} 씨가 {{user}} 씨를 {{user}} 씨와 {{user}} 씨의"), "당신, 당신은 당신이 당신을 당신과 당신의");
    assert.equal(fill("{{user}} 씨에게 {{user}} 씨도 {{user}} 씨예요? {{user}} 씨입니까? {{user}} 씨"), "당신에게 당신도 당신이에요? 당신입니까? 당신");
    assert.equal(fill("'{{user}} 씨'라고 부르며"), "'당신'이라고 부르며");
  });

  it("씨로 시작하는 다른 낱말은 그대로 둔다", () => {
    assert.equal(fill("{{user}} 씨앗을 {{user}} 씨익 {{user}} 씨름"), "당신 씨앗을 당신 씨익 당신 씨름");
  });

  it("부르는 말의 아·야를 떼고, 서술과 야말로는 조사로 둔다", () => {
    assert.equal(fill("{{user}}야, {{user}}아! {{user}}야~ {{user}}야… {{user}}아(야), {{user}}야 이리 와"), "당신, 당신! 당신~ 당신… 당신, 당신 이리 와");
    assert.equal(fill("{{user}}야말로 범인은 {{user}}야. {{user}}아니면"), "당신이야말로 범인은 당신이야. 당신아니면");
  });

  it("이름이 있는 독자와 캐릭터 이름에는 적용하지 않는다", () => {
    assert.equal(fill("{{user}}님 {{user}} 씨는 {{user}}야,", "민준"), "민준님 민준 씨는 민준아,");
    assert.equal(fill("{{user}}님 {{user}} 씨는 {{user}}야,", "나"), "나님 나 씨는 나야,");
    assert.equal(fillPlaceholders("{{char}}님 {{char}} 씨 {{char}}야,", { user: "당신", char: "당신" }), "당신님 당신 씨 당신아,");
  });

  it("첫 장면의 이용자 표식은 그대로 두고 나머지만 채운다", () => {
    assert.equal(fillOpening('@{{user}}@ "안녕" {{user}}님', { user: "당신", char: "차무겸" }), '@이용자@ "안녕" 당신');
  });

  it("공개 글의 '{{user}}님'은 예전과 같은 글이 된다", () => {
    const before = (text: string) => fillPlaceholders(text.replace(/\{\{\s*user\s*\}\}\s*님/gi, "당신"), { user: "당신", char: "차무겸" });
    for (const josa of ["", ",", "이", "은", "을", "과", "의", "께", "께서", "에게", "으로", "이라고", "이에요", "이나", "이야말로", "들", " 여기", "은(는)", "\n다음"]) {
      for (const gap of ["", " ", "\n"]) {
        const text = `{{char}}가 {{user}}${gap}님${josa} {{user}}를`;
        assert.equal(publicText(text, "차무겸"), before(text), text);
      }
    }
  });
});
