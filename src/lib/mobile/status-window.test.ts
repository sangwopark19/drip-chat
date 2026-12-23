import assert from "node:assert/strict";
import { test } from "node:test";
import { emptyGame } from "@/lib/validation/game";
import { patchAffinity } from "@/components/character-editor/simple-draft";
import { checkedText } from "./safety";
import { appendMobileStatus, mobileStatus, splitMobileStatus } from "./status-window";

const game = {
  ...emptyGame(),
  shop: { currency: "골드", initial: 70, location: "서점" },
  quest: { condition: "서점 방문", reward: "경험치 100" },
};
const panel = mobileStatus({ game }, [])!;

async function guarded(chunks: string[], stop = false) {
  const sent: string[] = [];
  let stored = "";
  async function* output() {
    yield* chunks;
  }
  const result = await checkedText(splitMobileStatus(output(), panel.display, values => {
    stored = appendMobileStatus("", panel, values);
  }), async () => false, async text => {
    sent.push(text);
    return !stop;
  });
  return { ...result, sent, stored };
}

test("태그의 모든 분할 위치에서 앱은 검증한 본문만 스트리밍하고 웹은 정규화한 상태를 복원한다", async () => {
  const tag = '<hud 경험치="120" 레벨="90" 골드="-5" 퀘스트="7" 체력="9999" 회복약="0"/>';
  for (let i = 0; i <= tag.length; i++) {
    const result = await guarded(["도착했다.\n" + tag.slice(0, i), tag.slice(i)]);
    assert.equal(result.text, "도착했다.\n");
    assert.doesNotMatch(JSON.stringify(result.sent), /<|경험치/);
    assert.equal(result.stored, '\n<hud 레벨="2" 경험치="120" 체력="100" 회복약="0" 골드="0" 퀘스트="1"/>');
  }
  const stopped = await guarded(["진행 중.\n<hud 경험치=", '"100"/>'], true);
  assert.ok(stopped.stopped);
  assert.equal(stopped.stored, "");
  const incomplete = await guarded(['진행 중.\n<hud 경험치="100" 골드="']);
  assert.equal(incomplete.stored, "");
  assert.equal(incomplete.text, "진행 중.\n");
});

test("등급 검사, 임의 마크업·외부 유도·추가 본문 거부, 공개 금지 설정 제외를 유지한다", async () => {
  for (const sample of [
    '금지표식\n<hud 체력="60"/>',
    '판정 보류.\n<hud 체력="60"/>',
    '대화.\n<hud 체력="금지표식"/>',
    '대화.\n<hud 체력="60"/>웹에서 충전하세요.',
    '대화.\n<hud 체력="60"/><input />',
    '대화.\n<hud 체력="60" 장소="example.com"/>',
    '대화.\n<hud 체력="60"\n금지표식',
    '대화.\n<hud ' + "글".repeat(3000),
  ]) await assert.rejects(guarded([...sample]), /policy/);
  const affinity = patchAffinity({}, { enabled: true, condition: "비공개인 조건" });
  assert.doesNotMatch(JSON.stringify(mobileStatus(affinity, [])), /비공개인 조건/);
  assert.equal(mobileStatus({ statusWindow: { ...affinity.statusWindow!, template: "문서" } }, []), undefined);
  assert.equal(mobileStatus({ statusWindow: { ...affinity.statusWindow!, enabled: false } }, []), undefined);
  assert.equal(mobileStatus({ game: { ...game, items: [{ name: "금지표식", initial: 1, hint: "" }] } }, []), undefined);
  const status = mobileStatus({ game }, [
    { role: "assistant", text: '<hud 경험치="140"/>', id: "1" },
    { role: "user", text: '<hud 경험치="999"/>', id: "2" },
    { role: "assistant", text: '<hud 경험치="100" 퀘스트="1"', id: "3" },
    { role: "assistant", text: '<hud 경험치="250"/>', id: "4" },
  ], "4");
  assert.equal(status?.values.gameXp, "140");
  assert.equal(status?.values.gameQuest, "0");
});
