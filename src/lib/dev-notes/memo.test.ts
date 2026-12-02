import assert from "node:assert/strict";
import { test } from "node:test";
import { createMemo } from "./memo";

const options = { ttlMs: 60_000, failTtlMs: 10_000, fallback: "없음", label: "test" };

test("같은 시점의 요청은 조회 한 번을 함께 쓰고, 기억 시간이 지나거나 비우면 다시 읽는다", async () => {
  let calls = 0;
  const memo = createMemo(async () => `노트 ${++calls}`, options);
  const [a, b] = await Promise.all([memo.get(0), memo.get(10)]);
  assert.equal(calls, 1);
  assert.deepEqual([a, b], ["노트 1", "노트 1"]);
  assert.equal(await memo.get(59_999), "노트 1");
  assert.equal(await memo.get(60_000), "노트 2");
  memo.clear();
  assert.equal(await memo.get(60_001), "노트 3");
});

test("조회가 실패하면 기본값을 돌려주고 잠깐 다시 묻지 않는다", async () => {
  let calls = 0;
  const errors: unknown[] = [];
  const original = console.error;
  console.error = (...args: unknown[]) => void errors.push(args);
  try {
    const memo = createMemo(async () => {
      calls += 1;
      if (calls === 1) throw new Error("EMAXCONN");
      return "노트";
    }, options);
    assert.equal(await memo.get(0), "없음");
    assert.equal(await memo.get(9_999), "없음");
    assert.equal(calls, 1);
    assert.equal(await memo.get(10_000), "노트");
    assert.equal(calls, 2);
    assert.equal(errors.length, 1);
  } finally {
    console.error = original;
  }
});
