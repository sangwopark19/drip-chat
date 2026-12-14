import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { chatPreview } from "./chat-preview";

/* 채팅 목록 미리보기. 실행: pnpm test */

const cast = [
  { name: "민재", aliases: ["재야"] },
  { name: "한 서윤", aliases: [] },
];

describe("채팅 목록 미리보기 (chatPreview)", () => {
  it("지문 앞의 화자 표시도 작품 명단으로 걷어낸다", () => {
    assert.equal(chatPreview('@민재@ 고개를 든다 "나도 갈래."', { cast, characterName: "한별" }), '고개를 든다 "나도 갈래."');
  });

  it("띄어쓰기가 있는 이름·별명·캐릭터 본인 표시도 뺀다", () => {
    const text = '@한 서윤@ *창밖을 본다.*\n@재야@ "응."\n@한별@ "가자."';
    assert.equal(chatPreview(text, { cast, characterName: "한별" }), '창밖을 본다. "응." "가자."');
  });

  it("이름을 넘기면 이름 자리를 대화방 화면처럼 채운다 (조사도 맞춘다)", () => {
    const names = { user: "하늘", char: "도재윤" };
    assert.equal(chatPreview('{{char}}이 {{user}}를 본다. "{{user}}, 왔어?"', { names }), '도재윤이 하늘을 본다. "하늘, 왔어?"');
    assert.equal(chatPreview("{{user}}를 본다."), "{{user}}를 본다.");
  });

  it("인물 카드가 없는 작품은 본문의 골뱅이를 그대로 둔다", () => {
    assert.equal(chatPreview("@민재@ 고개를 든다", { cast: [], characterName: "한별" }), "@민재@ 고개를 든다");
    assert.equal(chatPreview("메일은 help@areun.ai 로", { cast, characterName: "한별" }), "메일은 help@areun.ai 로");
  });

  it("상태 태그와 상태창 태그(켠 작품)를 빼고 120자로 자른다", () => {
    const text = `<status date="1일" location="집"/>\n${"가".repeat(130)}\n<hud 날짜="1일"/>`;
    const out = chatPreview(text, { statusWindow: true });
    assert.equal(out, "가".repeat(120));
  });

  it("빈 메시지는 빈 글", () => {
    assert.equal(chatPreview(null), "");
  });
});
