import assert from "node:assert/strict";
import { test } from "node:test";
import type postgres from "postgres";
import { createIdleKeeper, type IdleKeeperDeps } from "./idle-keeper";
import { withoutPipelining } from "./index";

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** waitUntil에 넘긴 대기가 끝났는지 지켜본다. */
function harness(overrides: Partial<IdleKeeperDeps> = {}) {
  const waits: { promise: Promise<unknown>; done: boolean }[] = [];
  const deps: IdleKeeperDeps = {
    enabled: true,
    waitUntil: (promise) => {
      const entry = { promise, done: false };
      void promise.then(() => (entry.done = true));
      waits.push(entry);
    },
    getDeadline: () => undefined,
    now: Date.now,
    ...overrides,
  };
  return { deps, waits };
}

test("연결을 돌려주면 쉬는 연결이 닫힐 시간(idle + 100ms)만큼 요청을 붙잡는다", async () => {
  const { deps, waits } = harness();
  const keep = createIdleKeeper(50, deps);
  keep();
  assert.equal(waits.length, 1);
  await sleep(100);
  assert.equal(waits[0].done, false);
  await sleep(120);
  assert.equal(waits[0].done, true);
});

test("새로 돌려주면 이전 대기를 풀고 가장 최근 요청 하나만 붙잡는다", async () => {
  const { deps, waits } = harness();
  const keep = createIdleKeeper(200, deps);
  keep();
  keep();
  await sleep(10);
  assert.deepEqual(
    waits.map((w) => w.done),
    [true, false],
  );
});

test("함수 마감 1초 전을 넘기지 않고, Vercel 밖이면 아무것도 하지 않는다", async () => {
  const soon = harness({ getDeadline: () => new Date(Date.now() + 1_150) });
  createIdleKeeper(10_000, soon.deps)();
  await sleep(250);
  assert.equal(soon.waits[0].done, true);

  const local = harness({ enabled: false });
  createIdleKeeper(5_000, local.deps)();
  assert.equal(local.waits.length, 0);
});

test("쿼리와 트랜잭션이 끝나 연결을 돌려줄 때마다 onRelease를 부른다", async () => {
  const events: string[] = [];
  const reserved = {
    unsafe: () => Object.assign(Promise.resolve([{ ok: 1 }]), { values: () => Promise.resolve([[1]]) }),
    release: () => events.push("release"),
  };
  const fake = {
    reserve: async () => reserved,
    begin: async (fn: () => Promise<unknown>) => {
      events.push("begin");
      return fn();
    },
  } as unknown as postgres.Sql;
  const sql = withoutPipelining(fake, () => events.push("onRelease"));

  assert.deepEqual(await sql.unsafe("select 1"), [{ ok: 1 }]);
  assert.deepEqual(events, ["release", "onRelease"]);

  events.length = 0;
  assert.equal(await sql.begin(async () => "done"), "done");
  assert.deepEqual(events, ["begin", "onRelease"]);

  events.length = 0;
  await assert.rejects(sql.begin(async () => Promise.reject(new Error("rollback"))));
  assert.deepEqual(events, ["begin", "onRelease"]);
});
