import assert from "node:assert/strict";
import { test } from "node:test";
import { rankingSelection } from "./ranking-options";

test("장르별 기본 기간을 유지하고 최신순에는 순위를 표시하지 않는다", () => {
  assert.deepEqual(rankingSelection({}, "realtime"), { sort: "chats", ranked: true, hours: 3 });
  assert.deepEqual(rankingSelection({ sort: "new" }, "week"), { sort: "new", ranked: false, hours: 168 });
});

test("좋아요순과 대화량순은 고른 기간을 유지한다", () => {
  for (const sort of ["likes", "chats"]) {
    for (const [period, hours] of Object.entries({ realtime: 3, day: 24, week: 168, month: 720, all: null })) {
      assert.deepEqual(rankingSelection({ sort, period }, "week"), { sort, ranked: true, hours });
    }
  }
});

test("알 수 없는 기간과 정렬은 해당 페이지의 대화량 기본값을 사용한다", () => {
  assert.deepEqual(rankingSelection({ sort: "etc", period: "constructor" }, "day"), { sort: "chats", ranked: true, hours: 24 });
});
