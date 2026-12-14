import assert from "node:assert/strict";
import { it } from "node:test";
import { playerBubbles, playerCases, playerRequest } from "./__fixtures__/player-turns";

it("12장면 × 채팅·소설 × 사칭 설정의 변화를 비교한다", () => {
  assert.equal(playerCases.length, 48);
  assert.equal(new Set(playerCases.map((c) => c.id)).size, 12);
  for (const c of playerCases) {
    const request = playerRequest(c, "test", "07");
    const before = playerRequest(c, "test", "before01");
    const previous = playerRequest(c, "test", "01");
    assert.doesNotMatch(before.instructions, /@이름@|반응할 차례/);
    assert.doesNotMatch(previous.instructions, /반응할 차례/);
    assert.equal(previous.instructions.includes("짧은 맞장구"), !c.impersonation && !c.storyMode);
    const reminder = (messages: typeof request.messages) => messages.some(m => m.content.includes("지문·침묵을 발화로 바꾸지"));
    assert.deepEqual(request.messages[0], { role: "user", content: "(대화를 시작합니다)" });
    assert.equal(reminder(request.messages), !c.impersonation);
    assert.equal(reminder(previous.messages), false);
    assert.equal(request.messages.some(m => m.content.includes("위치·시선·자세·표정")), !c.impersonation);
    assert.ok(request.messages.some((m) => m.content.includes(c.user)));
    assert.equal(request.instructions.includes("@이름@"), !c.storyMode);
    assert.equal(request.instructions.includes("@이용자@"), !c.storyMode && c.impersonation);
    if (c.impersonation) {
      assert.deepEqual(request, previous);
      assert.match(request.instructions, /함께 서술해도 된다/);
    } else {
      assert.match(request.instructions, /입력한 말·행동은 언급해도 되지만 다시 대사로 쓰지 않는다/);
      assert.match(request.instructions, /행동·감정·생각.*짧은 맞장구.*반응할 차례에서 멈춘다/);
    }
  }
});

it("합성 답변과 별도로 화자를 판정한다. 사칭이 꺼져도 대필을 잘라내거나 다른 인물에게 붙이지 않는다", () => {
  for (const c of playerCases) {
    const group = c.group === "여러 인물";
    const body = `*서하가 기다린다.* @서하@ "${c.reply}"` + (group ? '\n@민 선배@ "그래."' : "") +
      (c.impersonation ? '\n@이용자@ "잠깐만."' : "");
    const expected: ReturnType<typeof playerBubbles> = [{ name: "서하", text: c.reply }];
    if (group) expected.push({ name: "민준", text: "그래." });
    if (c.impersonation) expected.push({ name: "이용자 역", text: "잠깐만." });
    const actual = playerBubbles(c.storyMode ? `서하가 물었다. “${c.reply}”` : body, c.storyMode, group);
    assert.deepEqual(actual, c.storyMode ? [] : expected);
    if (!c.storyMode && !c.impersonation) {
      assert.deepEqual(playerBubbles(body + '\n@민준@ "응." "몰라."', false, group).slice(-2), [
        { name: "이용자 역", text: "응." }, { name: "미상", text: "몰라." },
      ]);
    }
  }
});
