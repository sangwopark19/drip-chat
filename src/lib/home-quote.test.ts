import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { openingLine, pullQuote, quotedLines, resumeLine } from "./home-quote";

/* 홈 화면의 대사 한 줄. 실행: pnpm test */

describe("따옴표로 묶인 말 꺼내기 (quotedLines)", () => {
  it("큰따옴표·낫표를 나온 순서대로 꺼낸다", () => {
    assert.deepEqual(quotedLines('그가 웃었다. "왔어?" 잠시 뒤 “늦었네.” 그리고 「가자」'), ["왔어?", "늦었네.", "가자"]);
  });

  it("작은따옴표는 켰을 때만 읽고, 낱말 안의 아포스트로피는 대사로 읽지 않는다", () => {
    assert.deepEqual(quotedLines("'나 이제 말했어.' 7년 전 일이다."), []);
    assert.deepEqual(quotedLines("'나 이제 말했어.' 7년 전 일이다.", { single: true }), ["나 이제 말했어."]);
    assert.deepEqual(quotedLines("don't say it's fine", { single: true }), []);
  });
});

describe("대사 하나 고르기 (pullQuote)", () => {
  it("너무 짧은 말은 건너뛰고 처음 나오는 알맞은 말을 고른다", () => {
    assert.equal(pullQuote('"응." 그가 고개를 들었다. "틀린 문제는 다시 풀어 와요."'), "틀린 문제는 다시 풀어 와요.");
  });

  it("이용자 이름 자리가 든 말은 건너뛴다", () => {
    assert.equal(pullQuote('"{{user}} 씨, 또 지각입니까?" "오늘은 그냥 넘어가죠."'), "오늘은 그냥 넘어가죠.");
  });

  it("긴 말은 문장 단위로 줄이고, 첫 문장부터 넘치면 고르지 않는다", () => {
    const long = `"${"가".repeat(30)}. ${"나".repeat(30)}. ${"다".repeat(30)}."`;
    assert.equal(pullQuote(long), `${"가".repeat(30)}. ${"나".repeat(30)}.`);
    assert.equal(pullQuote(`"${"가".repeat(80)}."`), null);
  });

  it("대사가 없으면 null", () => {
    assert.equal(pullQuote("6년 전, 함께 가기로 한 제주행 비행기에 끝내 나타나지 않은 전 연인."), null);
    assert.equal(pullQuote(""), null);
    assert.equal(pullQuote(null), null);
  });
});

describe("캐릭터 소개 대사 (openingLine)", () => {
  it("이용자 역은 건너뛰고 따옴표 안의 화자 표식도 제거한다", () => {
    const firstMessage = '@이용자@ "오늘 어디로 갈까?"\n"@민재@ 서점으로 가자."';
    assert.equal(openingLine({ name: "한별", description: "", firstMessage }), "서점으로 가자.");
    assert.equal(openingLine({ name: "한별", description: "", firstMessage: '@{{user}}@ "오늘 어디로 갈까?"' }), null);
  });

  it("소개 글의 대사를 먼저 쓴다", () => {
    const line = openingLine({
      name: "정은재",
      description: "'나 이제 말했어. 우리 집에, 네 얘기.' 7년 전 공항에서 헤어진 사람.",
      firstMessage: '"오랜만이야, 정말로."',
    });
    assert.equal(line, "나 이제 말했어. 우리 집에, 네 얘기.");
  });

  it("소개 글에 대사가 없으면 첫 대사에서 고르고, 지문과 속마음은 넘긴다", () => {
    const line = openingLine({
      name: "도재윤",
      description: "6년 전, 함께 가기로 한 제주행 비행기에 끝내 나타나지 않은 전 연인.",
      firstMessage: "*서류철을 덮으며 고개를 든다.*\n'설마.'\n\"신랑 측 들러리 대표님이시죠. 담당 플래너 도재윤입니다.\"",
    });
    assert.equal(line, "신랑 측 들러리 대표님이시죠. 담당 플래너 도재윤입니다.");
  });

  it("첫 대사의 캐릭터 이름 자리는 채운다", () => {
    assert.equal(
      openingLine({ name: "백도겸", description: "", firstMessage: '"{{char}}입니다. 옆집으로 이사 왔습니다."' }),
      "백도겸입니다. 옆집으로 이사 왔습니다.",
    );
  });

  it("소개 글에서 고른 대사의 캐릭터 이름 자리도 채운다", () => {
    assert.equal(
      openingLine({ name: "윤하빈", description: "'{{char}}는 이번 주말만 네 거야.' 헤어진 지 석 달." }),
      "윤하빈은 이번 주말만 네 거야.",
    );
  });

  it("고를 대사가 없으면 null", () => {
    assert.equal(openingLine({ name: "가", description: "소개만 있는 작품", firstMessage: "*말없이 창밖을 본다.*" }), null);
    assert.equal(openingLine({ name: "가", description: "소개만 있는 작품" }), null);
  });
});

describe("최근 대화 한 줄 (resumeLine)", () => {
  it("AI가 대신 쓴 마지막 대사는 캐릭터 사진에 인용하지 않는다", () => {
    assert.deepEqual(resumeLine('@민재@ "뭐 해?" @이용자@ "그냥 있어."'), { line: "뭐 해?", quoted: true });
    assert.equal(resumeLine('@김 민수@ "그냥 있어."', { names: { user: "김 민수", char: "현" } }).quoted, false);
  });

  it("마지막 메시지의 마지막 대사를 고른다", () => {
    assert.deepEqual(resumeLine('*넥타이를 푼다.* "오늘은 여기까지 하죠." 그가 돌아선다. "내일 봐요."'), {
      line: "내일 봐요.",
      quoted: true,
    });
  });

  it("대사가 없으면 본문 앞부분을 그대로 보여 준다", () => {
    assert.deepEqual(resumeLine("*말없이 우산을 기울여 준다.*"), { line: "말없이 우산을 기울여 준다.", quoted: false });
  });

  it("인물 카드가 있는 작품은 화자 표시를 걷어낸 뒤 고른다", () => {
    const cast = [{ name: "민재", aliases: [] }];
    assert.deepEqual(resumeLine('@민재@ "나도 갈래."', { cast, characterName: "한별" }), { line: "나도 갈래.", quoted: true });
  });

  it("이름 자리를 채운 뒤 대사를 고른다", () => {
    assert.deepEqual(resumeLine('*{{char}}가 웃는다.* "{{user}}, 내일 봐."', { names: { user: "하늘", char: "서한" } }), {
      line: "하늘, 내일 봐.",
      quoted: true,
    });
  });

  it("빈 메시지는 빈 줄", () => {
    assert.deepEqual(resumeLine(null), { line: "", quoted: false });
  });
});
