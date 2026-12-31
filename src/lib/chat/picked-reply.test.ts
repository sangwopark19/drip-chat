import assert from "node:assert/strict";
import test from "node:test";
import { dropPickedReply, PICKED_REPLY_TTL, putPickedReply, takePickedReply } from "./picked-reply";

function memory() {
  const items = new Map<string, string>();
  return {
    items,
    getItem: (key: string) => items.get(key) ?? null,
    setItem: (key: string, value: string) => void items.set(key, value),
    removeItem: (key: string) => void items.delete(key),
  };
}

test("고른 답장은 같은 작품·같은 시작 설정의 방에서 한 번만 읽힌다", () => {
  const store = memory();
  putPickedReply({ work: "work", scene: "scene", index: 2 }, store, 1_000);
  assert.deepEqual(takePickedReply("work", "scene", store, 3_000), { index: 2 });
  // 새로 고침·뒤로 가기·effect 재실행
  assert.equal(takePickedReply("work", "scene", store, 3_001), null);
});

test("고르지 않고 방 주소만 열면 읽을 것이 없다", () => {
  assert.equal(takePickedReply("work", "scene", memory(), 1_000), null);
});

test("다른 작품이나 다른 시작 설정이면 보내지 않고 지운다", () => {
  for (const [work, scene] of [["other", "scene"], ["work", "other"]]) {
    const store = memory();
    putPickedReply({ work: "work", scene: "scene", index: 0 }, store, 1_000);
    assert.equal(takePickedReply(work, scene, store, 1_500), null);
    assert.equal(store.items.size, 0);
    assert.equal(takePickedReply("work", "scene", store, 1_500), null);
  }
});

test("시간이 지났거나 시각이 앞서면 버린다", () => {
  for (const now of [1_000 + PICKED_REPLY_TTL + 1, 999]) {
    const store = memory();
    putPickedReply({ work: "work", scene: "scene", index: 0 }, store, 1_000);
    assert.equal(takePickedReply("work", "scene", store, now), null);
    assert.equal(store.items.size, 0);
  }
});

test("답장을 고르지 않고 시작하면 앞서 적은 것도 지운다", () => {
  const store = memory();
  putPickedReply({ work: "work", scene: "scene", index: 0 }, store, 1_000);
  dropPickedReply(store);
  assert.equal(takePickedReply("work", "scene", store, 1_001), null);
});

test("깨진 값과 막힌 저장소에서도 방은 열린다", () => {
  const store = memory();
  for (const raw of ["{", "null", '{"work":"work","scene":"scene","index":-1,"at":1000}', '{"work":"work","scene":"scene","index":"0","at":1000}']) {
    store.items.set("areun.picked-reply.v1", raw);
    assert.equal(takePickedReply("work", "scene", store, 1_000), null);
    assert.equal(store.items.size, 0);
  }
  const blocked = {
    getItem() { throw new Error("denied"); }, setItem() { throw new Error("denied"); }, removeItem() { throw new Error("denied"); },
  };
  putPickedReply({ work: "work", scene: "scene", index: 0 }, blocked);
  dropPickedReply(blocked);
  assert.equal(takePickedReply("work", "scene", blocked), null);
});

test("답장 글이 아니라 번호만 적는다", () => {
  const store = memory();
  putPickedReply({ work: "work", scene: "scene", index: 1 }, store, 1_000);
  assert.deepEqual(JSON.parse([...store.items.values()][0]), { work: "work", scene: "scene", index: 1, at: 1_000 });
});

test("누를 때 보여 준 1회 값을 함께 넘긴다. 무료(0)도 값이다", () => {
  for (const cost of [0, 60]) {
    const store = memory();
    putPickedReply({ work: "work", scene: "scene", index: 0, cost }, store, 1_000);
    assert.deepEqual(takePickedReply("work", "scene", store, 1_001), { index: 0, cost });
  }
});
