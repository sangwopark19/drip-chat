import assert from "node:assert/strict";
import test from "node:test";
import { inlineText, segmentReply } from "./chat-segments";
import { BEAT_MAX, firstParagraph, storyPieces, type StoryPiece } from "./chat-story";

const read = (text: string, source: "assistant" | "opening" | "situation" = "assistant") =>
  segmentReply(text, { source, speakers: [{ name: "민재", aliases: [] }, { name: "서윤", aliases: [] }] as never }) ?? [];
const shape = (pieces: StoryPiece[]) => pieces.map(p =>
  p.type === "bubble" ? [p.speaker ?? "", ...p.parts.map(part => `${part.type}:${inlineText(part.children)}`)]
    : p.type === "prose" ? `prose:${inlineText(p.children)}` : p.type);

test("짧은 지문은 뒤따르는 대사와 한 말풍선이다", () => {
  assert.deepEqual(shape(storyPieces(read('*펜을 내려놓고 턱을 괸다.*\n"왜 멈추지?"'))), [["", "beat:펜을 내려놓고 턱을 괸다.", 'line:"왜 멈추지?"']]);
});

test("같은 인물의 대사는 사이에 짧은 지문이 있어도 한 말풍선이다", () => {
  assert.deepEqual(shape(storyPieces(read('*웃는다.* "처음이군." *다가온다.* "대답해."'))),
    [["", "beat:웃는다.", 'line:"처음이군."', "beat:다가온다.", 'line:"대답해."']]);
});

test("긴 서술은 말풍선을 끊고 줄글로 남는다", () => {
  const long = "비".repeat(BEAT_MAX + 1);
  assert.deepEqual(shape(storyPieces(read(`"왔네." *${long}* "앉아."`))), [["", 'line:"왔네."'], `prose:${long}`, ["", 'line:"앉아."']]);
});

test("다른 인물의 대사는 새 말풍선이고 사이 지문은 다음 말풍선에 붙는다", () => {
  assert.deepEqual(shape(storyPieces(read('@서윤@ "가자." *민재가 끼어든다.* @민재@ "나도."'))),
    [["서윤", 'line:"가자."'], ["민재", "beat:민재가 끼어든다.", 'line:"나도."']]);
});

test("뒤에 대사가 없는 지문은 앞 말풍선에, 대사가 아예 없으면 줄글로 둔다", () => {
  assert.deepEqual(shape(storyPieces(read('"가자." *먼저 일어선다.*'))), [["", 'line:"가자."', "beat:먼저 일어선다."]]);
  assert.deepEqual(shape(storyPieces(read("비가 그쳤다.", "situation"))), ["prose:비가 그쳤다."]);
});

test("상태 줄과 코드 블록은 말풍선 밖에 둔다", () => {
  assert.deepEqual(shape(storyPieces(read('"잘 부탁드립니다."\n\n```\n💗 마음 20\n```', "opening"))), [["", 'line:"잘 부탁드립니다."'], "block"]);
  assert.deepEqual(shape(storyPieces(read('📅 D-30 | 💛 마음 0%\n"왔어?"'))), ["status", ["", 'line:"왔어?"']]);
});

test("조각을 다시 이으면 원래 글자가 순서대로 남는다", () => {
  const segments = read('*고개를 든다.* @민재@ "왔네?" *웃는다.*\n\n그날 밤.\n\n@서윤@ "응."');
  const all = (nodes: { children: Parameters<typeof inlineText>[0] }[]) => nodes.map(n => inlineText(n.children)).join("");
  assert.equal(
    storyPieces(segments).map(p => p.type === "bubble" ? all(p.parts) : p.type === "prose" ? inlineText(p.children) : "").join(""),
    all(segments as never),
  );
});

test("접은 장면은 첫 문단만 보인다", () => {
  assert.deepEqual(firstParagraph(read("첫 문단.\n둘째 줄.\n\n둘째 문단.", "situation")).text.startsWith("첫 문단."), true);
  assert.equal(firstParagraph(read("첫 문단.\n\n둘째 문단.", "situation")).more, true);
  assert.deepEqual(firstParagraph(read("한 문단.", "situation")), { text: "한 문단.", more: false });
  assert.deepEqual(firstParagraph([]), { text: "", more: false });
});
