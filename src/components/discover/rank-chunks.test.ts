import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { rankChunks } from "./rank-chunks";

const ranks = (n: number) => Array.from({ length: n }, (_, i) => i + 1);
const shape = (n: number) => rankChunks(ranks(n), 3).map(({ start, list }) => [start + 1, list.at(-1)]);

describe("rankChunks", () => {
  it("4위부터 10위까지를 첫 묶음으로, 그 뒤는 10위 단위로 나눈다", () => {
    assert.deepEqual(shape(60), [
      [4, 10],
      [11, 20],
      [21, 30],
      [31, 40],
      [41, 50],
      [51, 60],
    ]);
  });

  it("마지막 묶음은 남은 만큼만 담는다", () => {
    assert.deepEqual(shape(8), [[4, 8]]);
    assert.deepEqual(shape(25), [
      [4, 10],
      [11, 20],
      [21, 25],
    ]);
  });

  it("대사 카드로 다 보여 주면 묶음이 없다", () => {
    assert.deepEqual(rankChunks(ranks(3), 3), []);
    assert.deepEqual(rankChunks([], 3), []);
  });

  it("묶음의 자리(start)와 항목이 원래 순서를 지킨다", () => {
    const chunks = rankChunks(ranks(12), 3);
    assert.deepEqual(chunks[0], { start: 3, list: [4, 5, 6, 7, 8, 9, 10] });
    assert.deepEqual(chunks[1], { start: 10, list: [11, 12] });
  });
});
