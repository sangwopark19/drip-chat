import assert from "node:assert/strict";
import { describe, test } from "node:test";
import type { MdInline } from "./chat-markdown";
import { splitStatusLines, statusLineParts } from "./chat-status-line";

const text = (t: string): MdInline => ({ type: "text", text: t });
const narration = (t: string): MdInline => ({ type: "narration", children: [text(t)] });

describe("statusLineParts", () => {
  test("| 로 나눈 짧은 칸은 상태 줄", () => {
    assert.deepEqual(statusLineParts("📅 D-30 | 📍 첫 출근 경호 | 💛 마음 0% | 🛡️ 신뢰 10%"), ["📅 D-30", "📍 첫 출근 경호", "💛 마음 0%", "🛡️ 신뢰 10%"]);
    assert.deepEqual(statusLineParts("D-30｜첫 출근"), ["D-30", "첫 출근"]);
  });

  test("그림 문자로 시작하는 짧은 한 칸도 상태 줄", () => {
    assert.deepEqual(statusLineParts("💗 마음 ██░░░░░░░░ 20"), ["💗 마음 ██░░░░░░░░ 20"]);
  });

  test("문장·빈 칸·긴 칸은 상태 줄이 아니다", () => {
    assert.equal(statusLineParts("창밖으로 학원가 간판 불빛이 하나둘 꺼지고 있다."), null);
    assert.equal(statusLineParts("📍 " + "가".repeat(50)), null);
    assert.equal(statusLineParts("마음 | "), null);
    assert.equal(statusLineParts("   "), null);
    assert.equal(statusLineParts(`${"가".repeat(41)} | 나`), null);
  });
});

describe("splitStatusLines", () => {
  test("상태 줄이 없으면 받은 그대로", () => {
    const children = [narration("고개를 든다."), text(" 창밖을 본다.")];
    const out = splitStatusLines(children);
    assert.equal(out.length, 1);
    assert.equal(out[0].type, "narration");
    assert.equal(out[0].type === "narration" && out[0].children, children);
  });

  test("지문 뒤 줄의 상태 줄을 떼어 낸다", () => {
    const out = splitStatusLines([narration("붕대 감긴 팔을 감춘다."), text("\n📅 D-30 | 💛 마음 0%\n🛡️ 신뢰 10%")]);
    assert.deepEqual(out, [
      { type: "narration", children: [narration("붕대 감긴 팔을 감춘다.")] },
      { type: "status", lines: [["📅 D-30", "💛 마음 0%"], ["🛡️ 신뢰 10%"]] },
    ]);
  });

  test("지문 표시가 섞인 줄은 상태 줄로 보지 않는다", () => {
    const out = splitStatusLines([text("📅 "), narration("오늘"), text(" | 맑음")]);
    assert.equal(out.length, 1);
    assert.equal(out[0].type, "narration");
  });

  test("상태 줄 앞뒤 지문은 줄바꿈을 지켜 이어 붙인다", () => {
    const out = splitStatusLines([text("첫 줄\n둘째 줄\n📅 D-1 | 밤\n끝 줄")]);
    assert.deepEqual(out, [
      { type: "narration", children: [text("첫 줄"), text("\n"), text("둘째 줄")] },
      { type: "status", lines: [["📅 D-1", "밤"]] },
      { type: "narration", children: [text("끝 줄")] },
    ]);
  });
});
