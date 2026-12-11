import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { devNoteMonth, splitByMonth } from "./shared";

/*
 * 개발자 노트 화면의 월별 묶음은 서울 날짜로 나눈다.
 * 실행: pnpm test
 */

const kst = (local: string) => new Date(`${local}+09:00`);

describe("개발자 노트 월별 묶음", () => {
  test("서울 날짜로 달을 정한다 (UTC로는 전달이어도)", () => {
    assert.deepEqual(devNoteMonth(kst("2026-12-01T00:10:00")), { key: "2026-12", label: "2026년 12월" });
    assert.deepEqual(devNoteMonth(new Date("2026-11-30T15:00:00Z")), { key: "2026-12", label: "2026년 12월" });
    assert.deepEqual(devNoteMonth(new Date("2026-11-30T14:59:00Z")), { key: "2026-11", label: "2026년 11월" });
  });

  test("해가 바뀌어도 연도를 함께 적는다", () => {
    assert.deepEqual(devNoteMonth(kst("2027-01-02T09:00:00")), { key: "2027-01", label: "2027년 1월" });
  });

  test("최신순 목록을 순서를 지킨 채 이어진 묶음으로 나눈다", () => {
    const notes = [
      { id: "a", publishedAt: kst("2026-12-11T10:00:00") },
      { id: "b", publishedAt: kst("2026-12-02T10:00:00") },
      { id: "c", publishedAt: kst("2026-11-06T10:00:00") },
      { id: "d", publishedAt: kst("2026-10-31T23:59:00") },
    ];
    const groups = splitByMonth(notes);
    assert.deepEqual(
      groups.map((g) => [g.label, g.items.map((n) => n.id)]),
      [
        ["2026년 12월", ["a", "b"]],
        ["2026년 11월", ["c"]],
        ["2026년 10월", ["d"]],
      ],
    );
  });

  test("빈 목록이면 묶음도 없다", () => {
    assert.deepEqual(splitByMonth([]), []);
  });
});
