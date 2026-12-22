import assert from "node:assert/strict";
import { test } from "node:test";
import { READING_TTL } from "./checkout-reading";
import { roomReadings } from "./room-reading";
import { createStoreVisit, storeVisit } from "./store-visit";

const source = { roomId: "one", modelId: "standard", userId: "reader", readingKey: "test" };

test("상점은 마지막으로 연 방만 같은 계정에서 45분간 연결한다", () => {
  const tab = createStoreVisit();
  let updates = 0;
  const off = tab.subscribe(() => updates++);
  tab.begin(source, 1);
  const first = tab.snapshot()!;
  assert.equal(tab.available(first, "reader", READING_TTL), true);
  assert.equal(tab.available(first, "reader", READING_TTL + 1), false);
  assert.equal(tab.available(first, "another", 2), false);
  assert.equal(createStoreVisit().available(first, "reader", 2), false);
  tab.begin({ ...source, roomId: "two" }, 2);
  assert.equal(tab.available(first, "reader", 2), false);
  tab.end(first);
  tab.clear("one");
  assert.equal(tab.snapshot()?.roomId, "two");
  off();
  tab.clear();
  assert.equal(tab.snapshot(), null);
  assert.equal(updates, 2);
});

test("결제창 준비는 초안을 소비하지 않고 방 삭제·로그아웃 때 연결도 지운다", () => {
  const reading = { draft: "a", rejected: "b", top: 72, following: false };
  storeVisit.begin(source);
  roomReadings.put("one", reading);
  assert.deepEqual(roomReadings.peek("one"), reading);
  assert.deepEqual(roomReadings.take("one"), reading);
  assert.equal(roomReadings.peek("one"), undefined);
  roomReadings.forget("one");
  assert.equal(storeVisit.snapshot(), null);
  storeVisit.begin(source);
  roomReadings.put("one", reading);
  roomReadings.clear();
  assert.equal(storeVisit.snapshot(), null);
  assert.equal(roomReadings.peek("one"), undefined);
});
