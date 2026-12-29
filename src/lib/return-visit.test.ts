import assert from "node:assert/strict";
import { test } from "node:test";
import { adGoals, sumMetric, type GoalInput } from "@/lib/reader-metrics";
import { clockLabel, isTalkAnswer, TALK_REASONS, untilLabel } from "@/lib/return-visit";

test("다시 열리는 시각까지 남은 시간을 읽기 쉬운 단위로 적는다", () => {
  const minute = 60_000;
  assert.deepEqual([0, 1, 1.2, 40, 59, 60, 64, 65, 200, 239].map(n => untilLabel(n * minute)),
    ["곧", "곧", "약 2분 뒤", "약 40분 뒤", "약 59분 뒤", "약 1시간 뒤", "약 1시간 뒤", "약 1시간 10분 뒤", "약 3시간 20분 뒤", "약 4시간 뒤"]);
  assert.equal(untilLabel(-5 * minute), "곧");
  assert.deepEqual([0, -1, 999, 61_000, 34_867_000, 86_400_000].map(clockLabel), ["00:00:00", "00:00:00", "00:00:01", "00:01:01", "09:41:07", "24:00:00"]);
});

test("대화 의견은 정해 둔 값만 받는다", () => {
  assert.ok(isTalkAnswer("good") && isTalkAnswer("bad"));
  for (const value of ["bad:", "bad:없는 사유", "good:other", "", null, 3]) assert.equal(isTalkAnswer(value), false, String(value));
  assert.ok(TALK_REASONS.every(reason => isTalkAnswer(`bad:${reason.value}`)));
});

const base: GoalInput = {
  signups: 50, returned: 10, adVisitors: 1000, adStarted: 150, adSignups: 20, adSpend: 200_000, costComplete: true,
  spent: { recent: 20, recentNext: 9, before: 20, beforeNext: 8 },
};
const states = (change: Partial<GoalInput>) => adGoals({ ...base, ...change }).map(goal => goal.state);

test("광고 재개 조건은 경계값을 충족으로 보고 표본이 적으면 판단하지 않는다", () => {
  assert.deepEqual(states({}), ["met", "met", "met", "met"]);
  assert.deepEqual(states({ returned: 9, adStarted: 149, adSpend: 200_020, spent: { ...base.spent, recentNext: 8 } }), ["short", "short", "short", "short"]);
  assert.deepEqual(states({ signups: 29, adVisitors: 299, adSignups: 9, spent: { ...base.spent, before: 19 } }), ["wait", "wait", "wait", "wait"]);
  // 광고비가 빠진 날이 있으면 값은 보여 주되 충족으로 판단하지 않는다.
  const [, , cost] = adGoals({ ...base, costComplete: false });
  assert.deepEqual([cost.value, cost.state], ["10,000원", "wait"]);
  assert.deepEqual(adGoals({ ...base, adSpend: null })[2].value, null);
  assert.deepEqual(adGoals({ ...base, signups: 0, returned: 0 })[0], { ...adGoals(base)[0], value: null, detail: "0/0명", state: "wait" });
});

test("집계하지 않은 날은 0명으로 치지 않고 더하기에서만 뺀다", () => {
  assert.equal(sumMetric([{ day: "a", signups: 2 }, { day: "b" }, { day: "c", signups: 0 }], "signups"), 2);
});
