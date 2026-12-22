import assert from "node:assert/strict";
import { test } from "node:test";
import { createMemo, oneAtATime } from "./memo";

/** 테스트에서 시간을 직접 옮기는 시계 */
function fakeClock() {
  const clock = { t: 0, now: () => clock.t };
  return clock;
}

const options = { ttlMs: 60_000, failTtlMs: 10_000, fallback: "없음", label: "test" };

/** console.error를 잠시 모은다(실패 로그가 테스트 출력에 섞이지 않게). */
async function captureErrors(run: (errors: unknown[]) => Promise<void>) {
  const errors: unknown[] = [];
  const original = console.error;
  console.error = (...args: unknown[]) => void errors.push(args);
  try {
    await run(errors);
  } finally {
    console.error = original;
  }
}

test("같은 시점의 요청은 조회 한 번을 함께 쓰고, 기억 시간이 지나거나 비우면 다시 읽는다", async () => {
  const clock = fakeClock();
  let calls = 0;
  const memo = createMemo(async () => `노트 ${++calls}`, { ...options, clock: clock.now });
  const [a, b] = await Promise.all([memo.get(), memo.get()]);
  assert.equal(calls, 1);
  assert.deepEqual([a, b], ["노트 1", "노트 1"]);
  clock.t = 59_999;
  assert.equal(await memo.get(), "노트 1");
  clock.t = 60_000;
  assert.equal(await memo.get(), "노트 2");
  memo.clear();
  assert.equal(await memo.get(), "노트 3");
});

test("조회가 실패하면 기본값을 돌려주고 잠깐 다시 묻지 않는다", async () => {
  await captureErrors(async (errors) => {
    const clock = fakeClock();
    let calls = 0;
    const memo = createMemo(
      async () => {
        calls += 1;
        if (calls === 1) throw new Error("EMAXCONN");
        return "노트";
      },
      { ...options, clock: clock.now },
    );
    assert.equal(await memo.get(), "없음");
    clock.t = 9_999;
    assert.equal(await memo.get(), "없음");
    assert.equal(calls, 1);
    clock.t = 10_000;
    assert.equal(await memo.get(), "노트");
    assert.equal(calls, 2);
    assert.equal(errors.length, 1);
  });
});

test("느리게 실패해도 실패한 시각부터 잠깐 다시 묻지 않는다", async () => {
  await captureErrors(async () => {
    const clock = fakeClock();
    let calls = 0;
    let rejectFirst: (err: Error) => void = () => {};
    const memo = createMemo(
      () => {
        calls += 1;
        if (calls === 1) return new Promise<string>((_, reject) => (rejectFirst = reject));
        return Promise.resolve("노트");
      },
      { ...options, clock: clock.now },
    );
    const pending = memo.get();
    // 연결을 기다리다 15초 뒤에 실패한다(대기 시간 10초보다 길다).
    clock.t = 15_000;
    rejectFirst(new Error("EMAXCONN"));
    assert.equal(await pending, "없음");
    clock.t = 24_999;
    assert.equal(await memo.get(), "없음");
    assert.equal(calls, 1);
    clock.t = 25_000;
    assert.equal(await memo.get(), "노트");
    assert.equal(calls, 2);
  });
});

test("oneAtATime은 여러 조회를 겹치지 않게 차례로 실행하고, 앞 조회가 실패해도 이어 간다", async () => {
  let running = 0;
  let peak = 0;
  const load = (value: number) => oneAtATime(async () => {
    peak = Math.max(peak, ++running);
    await new Promise((resolve) => setTimeout(resolve, 2));
    running -= 1;
    if (value === 2) throw new Error("EMAXCONN");
    return value;
  });
  const results = await Promise.allSettled([load(1)(), load(2)(), load(3)()]);
  assert.deepEqual(results.map((r) => r.status), ["fulfilled", "rejected", "fulfilled"]);
  assert.equal(peak, 1);
});
