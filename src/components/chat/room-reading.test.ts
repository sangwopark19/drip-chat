import assert from "node:assert/strict";
import { test } from "node:test";
import { createRoomReadingCache, followsReply } from "./room-reading";

test("방마다 미전송 초안과 위치를 분리하고, 복원한 사본과 삭제한 방을 남기지 않는다", () => {
  const cache = createRoomReadingCache(2);
  const a = { draft: "한글\n두 줄", top: 120, following: false };
  cache.put("방1", a);
  cache.put("방2", { draft: "", top: 0, following: true });
  assert.equal(cache.take("다른 방"), undefined);
  assert.deepEqual(cache.take("방1"), a);
  assert.equal(cache.take("방1"), undefined);
  cache.forget("방2");
  assert.equal(cache.take("방2"), undefined);
});

test("방을 다시 떠날 때 최신 값으로 갱신하고 오래된 기록부터 비운다", () => {
  const cache = createRoomReadingCache(2);
  const old = { draft: "이전", top: 0, following: false };
  cache.put("1", old);
  cache.put("2", old);
  cache.put("1", { ...old, draft: "최근" });
  cache.put("3", old);
  assert.equal(cache.take("2"), undefined);
  assert.equal(cache.take("1")?.draft, "최근");
});

test("생성 중 짧게 위로 올리면 추적을 멈추고 최신 답변까지 내리면 다시 따라간다", () => {
  assert.equal(followsReply(490, 500, 500, true), false);
  assert.equal(followsReply(490, 490, 800, false), false);
  assert.equal(followsReply(798, 490, 800, false), true);
  assert.equal(followsReply(800, 800, 900, true), true);
});
