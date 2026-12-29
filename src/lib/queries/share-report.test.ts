import assert from "node:assert/strict";
import { test } from "node:test";
import { shareReport } from "./share-report";

test("실행 중 같은 조건만 한 번 집계하고 완료 후에는 다시 조회한다", async () => {
  let calls = 0;
  const load = shareReport(async (day: string, period: string | null) => ({ day, period, seq: ++calls }));
  const request = load("2026-12-29", null);
  assert.equal(load("2026-12-29", null), request);
  assert.notEqual(load("2026-12-29", "7"), request);
  assert.notEqual(load("2026-12-30", null), request);
  assert.equal(calls, 3);
  await request;
  assert.equal((await load("2026-12-29", null)).seq, 4);
});

test("실패한 조회를 재시도할 수 있다", async () => {
  let calls = 0;
  const load = shareReport(async () => {
    if (!calls++) throw new Error("timeout");
    return 7;
  });
  await assert.rejects(load(), /timeout/);
  assert.equal(await load(), 7);
});
