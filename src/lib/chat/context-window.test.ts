import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { contextBlockSize, contextWindow } from "@/lib/chat/context-window";

/** 기록 전체 total개 중 끝부분 fetch개를 읽은 것처럼 만든다 (글자 수는 size(i)). */
function recentOf(total: number, fetch: number, size: (i: number) => number = () => 10) {
  const from = Math.max(0, total - fetch);
  return Array.from({ length: total - from }, (_, k) => ({ id: from + k, content: "가".repeat(size(from + k)) }));
}

describe("contextBlockSize", () => {
  it("기억 범위의 절반과 20 중 작은 값", () => {
    assert.equal(contextBlockSize(80), 20);
    assert.equal(contextBlockSize(40), 20);
    assert.equal(contextBlockSize(20), 10);
    assert.equal(contextBlockSize(12), 6);
    assert.equal(contextBlockSize(1), 1);
  });
});

describe("contextWindow", () => {
  it("기억 범위 안이면 처음부터 모두 보낸다", () => {
    const { start, messages } = contextWindow(recentOf(40, 42), 40, 40);
    assert.equal(start, 0);
    assert.equal(messages.length, 40);
  });

  it("기억 범위를 넘으면 블록 크기만큼 한 번에 밀어낸다", () => {
    assert.equal(contextWindow(recentOf(41, 42), 41, 40).start, 20);
    assert.equal(contextWindow(recentOf(60, 42), 60, 40).start, 20);
    assert.equal(contextWindow(recentOf(61, 42), 61, 40).start, 40);
  });

  it("블록 안에서는 시작 메시지가 그대로이고 경계에서만 바뀐다", () => {
    for (const limit of [20, 40, 80]) {
      const step = contextBlockSize(limit);
      let previous = -1;
      for (let total = 1; total <= 300; total++) {
        const { start, messages } = contextWindow(recentOf(total, limit + 2), total, limit);
        assert.equal(messages[0].id, start);
        assert.equal(start % step, 0);
        assert.ok(messages.length <= limit, `limit ${limit}, total ${total}`);
        if (total > limit) assert.ok(messages.length > limit - step, `limit ${limit}, total ${total}`);
        if (start !== previous && previous >= 0) {
          // 바뀌는 건 기억 범위를 넘어 새 블록이 시작될 때뿐이다.
          assert.equal((total - limit - 1) % step, 0, `limit ${limit}, total ${total}`);
        }
        previous = start;
      }
    }
  });

  it("더 많이 읽어도 결과가 같다 (메시지 수로만 정해진다)", () => {
    const a = contextWindow(recentOf(57, 42), 57, 40);
    const b = contextWindow(recentOf(57, 57), 57, 40);
    assert.equal(a.start, b.start);
    assert.deepEqual(a.messages, b.messages);
  });

  it("글자 수 상한을 넘으면 블록 단위로 더 밀어낸다", () => {
    // 80개 × 1,000자 = 8만 자 > 6만 자 → 20개를 더 밀어 60개(6만 자)
    const { start, messages } = contextWindow(recentOf(100, 82, () => 1000), 100, 80);
    assert.equal(start, 40);
    assert.equal(messages.length, 60);
  });

  it("기억 범위 안이어도 글자 수가 넘치면 블록 단위로 밀어낸다", () => {
    const { start, messages } = contextWindow(recentOf(30, 42, () => 5000), 30, 40);
    assert.equal(start, 20);
    assert.equal(messages.length, 10);
  });

  it("마지막 블록만으로도 넘치면 메시지 단위로 줄이고 최근 메시지는 남긴다", () => {
    const { start, messages } = contextWindow(recentOf(30, 42, () => 7000), 30, 40);
    assert.equal(start, 22);
    assert.equal(messages.length, 8);
    const huge = contextWindow(recentOf(3, 42, () => 70_000), 3, 40);
    assert.equal(huge.messages.length, 1);
  });
});
