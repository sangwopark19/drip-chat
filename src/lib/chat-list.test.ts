import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { roomLine, splitRooms } from "./chat-list";

/* 채팅 목록 화면 규칙. 실행: pnpm test */

describe("위 카드·아래 목록 나누기 (splitRooms)", () => {
  const room = (id: string, status = "ok") => ({ id, status });

  it("열 수 있는 최근 방 3개까지만 카드로 올리고, 나머지는 순서를 지켜 목록에 둔다", () => {
    const rooms = [room("a"), room("b"), room("c"), room("d"), room("e")];
    const { resume, rest } = splitRooms(rooms);
    assert.deepEqual(resume.map((r) => r.id), ["a", "b", "c"]);
    assert.deepEqual(rest.map((r) => r.id), ["d", "e"]);
  });

  it("삭제·위반·성인 가림 방은 더 최근이어도 카드에 올리지 않는다", () => {
    const rooms = [room("adult", "adult"), room("a"), room("deleted", "deleted"), room("b"), room("c"), room("d")];
    const { resume, rest } = splitRooms(rooms);
    assert.deepEqual(resume.map((r) => r.id), ["a", "b", "c"]);
    assert.deepEqual(rest.map((r) => r.id), ["adult", "deleted", "d"]);
  });

  it("이어보기는 고정한 방만 우선하고, 더 최근의 잠긴 방과 알 수 없는 힌트는 올리지 않는다", () => {
    const rooms = [room("a"), room("b"), room("c"), { ...room("adult", "adult"), resumeHint: "choose" },
      { ...room("invalid"), resumeHint: "__proto__" }, { ...room("pinned"), resumeHint: "promise" }];
    const { resume, rest } = splitRooms(rooms);
    assert.deepEqual(resume.map(r => r.id), ["pinned", "a", "b"]);
    assert.deepEqual(rest.map(r => r.id), ["c", "adult", "invalid"]);
  });

  it("열 수 있는 방이 없으면 카드 없이 목록만", () => {
    const { resume, rest } = splitRooms([room("x", "violated"), room("y", "private")]);
    assert.deepEqual(resume, []);
    assert.equal(rest.length, 2);
  });
});

describe("방의 마지막 한 줄 (roomLine)", () => {
  it("캐릭터 답은 마지막 대사를 고른다", () => {
    const text = '*창가에 기대 있던 재윤이 고개를 돌린다.*\n\n"늦었네."\n\n*그가 작게 웃는다.* "우산은 또 어디 두고 왔어?"';
    assert.deepEqual(roomLine(text, "assistant"), { line: "우산은 또 어디 두고 왔어?", quoted: true, mine: false });
  });

  it("내 메시지와 캐릭터 답 모두 이름 자리를 채운다", () => {
    const names = { user: "하늘", char: "재윤" };
    assert.deepEqual(roomLine("{{char}}, 같이 가자", "user", { names }), { line: "재윤, 같이 가자", quoted: false, mine: true });
    assert.deepEqual(roomLine('"{{user}}, 늦었네."', "assistant", { names }), { line: "하늘, 늦었네.", quoted: true, mine: false });
  });

  it("대사가 없는 답은 본문 앞부분을 그대로", () => {
    assert.deepEqual(roomLine("*서한의 귀가 움찔한다.* 대답 대신 코트를 벗어 준다.", "assistant"), {
      line: "서한의 귀가 움찔한다. 대답 대신 코트를 벗어 준다.",
      quoted: false,
      mine: false,
    });
  });

  it("내 메시지는 따옴표가 있어도 대사를 고르지 않고 앞부분을 보여 준다", () => {
    assert.deepEqual(roomLine('그때 "괜찮아"라고 한 거, 진심이었어요.', "user"), {
      line: "그때 \"괜찮아\"라고 한 거, 진심이었어요.",
      quoted: false,
      mine: true,
    });
  });

  it("메시지가 없으면 빈 줄", () => {
    assert.deepEqual(roomLine(null, null), { line: "", quoted: false, mine: false });
  });
});

it("최근 대화에서도 댓글을 대표 대사로 뽑지 않는다", () => {
  const line = roomLine('# 제목\n본문\n## 댓글\n서하: “나도 봤어”', "assistant", { format: "board" });
  assert.match(line.line, /^제목/);
  assert.equal(line.quoted, false);
  assert.equal(line.mine, false);
});
