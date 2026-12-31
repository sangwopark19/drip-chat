import assert from "node:assert/strict";
import { test } from "node:test";
import { PERIOD_OPTIONS, rankingSelection } from "./ranking-options";

test("기간을 고르지 않으면 어느 랭킹이든 이번 주이고 최신순에는 순위를 표시하지 않는다", () => {
  assert.equal(PERIOD_OPTIONS[0].value, "week");
  assert.deepEqual(rankingSelection({}), { sort: "chats", ranked: true, hours: 168, basis: "최근 7일 대화순" });
  assert.deepEqual(rankingSelection({ sort: "new" }), { sort: "new", ranked: false, hours: 168, basis: "최근 공개순" });
});

test("좋아요순과 대화순은 고른 기간을 유지하고 기준 한 줄도 같은 기간을 말한다", () => {
  for (const [sort, label] of [["likes", "좋아요순"], ["chats", "대화순"]]) {
    for (const [period, hours, span] of [
      ["realtime", 3, "최근 3시간"], ["day", 24, "최근 24시간"], ["week", 168, "최근 7일"], ["month", 720, "최근 30일"], ["all", null, "누적"],
    ] as const) {
      assert.deepEqual(rankingSelection({ sort, period }), { sort, ranked: true, hours, basis: `${span} ${label}` });
    }
  }
});

test("알 수 없는 기간과 정렬은 이번 주 대화순으로 읽는다", () => {
  assert.deepEqual(rankingSelection({ sort: "etc", period: "constructor" }), { sort: "chats", ranked: true, hours: 168, basis: "최근 7일 대화순" });
});
