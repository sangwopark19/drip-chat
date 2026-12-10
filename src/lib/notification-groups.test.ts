import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { notificationGroupOf, splitByGroup } from "@/lib/notification-groups";

/*
 * 알림 화면의 날짜 묶음(오늘·어제·이번 주·이전)은 서울 날짜로 나눈다.
 * 실행: pnpm test
 */

// 서울 2026-12-10 09:30 = UTC 2026-12-10 00:30
const now = new Date("2026-12-10T00:30:00Z");
const kst = (local: string) => new Date(`${local}+09:00`);

describe("알림 날짜 묶음", () => {
  test("서울 날짜가 같으면 '오늘' (UTC로는 전날이어도)", () => {
    assert.equal(notificationGroupOf(kst("2026-12-10T00:05:00"), now), "today");
    assert.equal(notificationGroupOf(new Date("2026-12-09T15:00:00Z"), now), "today");
  });

  test("서울 전날 자정 직전은 '어제'", () => {
    assert.equal(notificationGroupOf(kst("2026-12-09T23:59:00"), now), "yesterday");
    assert.equal(notificationGroupOf(kst("2026-12-09T00:00:00"), now), "yesterday");
  });

  test("2~6일 전은 '이번 주', 7일 전부터 '이전'", () => {
    assert.equal(notificationGroupOf(kst("2026-12-08T23:00:00"), now), "week");
    assert.equal(notificationGroupOf(kst("2026-12-04T00:00:00"), now), "week");
    assert.equal(notificationGroupOf(kst("2026-12-03T23:59:00"), now), "earlier");
    assert.equal(notificationGroupOf(kst("2026-10-01T12:00:00"), now), "earlier");
  });

  test("시계 차이로 미래 시각이 와도 '오늘'", () => {
    assert.equal(notificationGroupOf(kst("2026-12-10T10:00:00"), now), "today");
  });

  test("ISO 문자열도 받는다 (UTC 15:00 = 서울 다음 날 0시)", () => {
    assert.equal(notificationGroupOf("2026-12-08T15:00:00.000Z", now), "yesterday");
    assert.equal(notificationGroupOf("2026-12-08T14:59:00.000Z", now), "week");
  });

  test("최신순 목록을 순서대로 이어진 묶음으로 나누고 빈 묶음은 만들지 않는다", () => {
    const items = [
      { id: "a", group: "today" as const },
      { id: "b", group: "today" as const },
      { id: "c", group: "week" as const },
      { id: "d", group: "earlier" as const },
    ];
    const groups = splitByGroup(items);
    assert.deepEqual(
      groups.map((g) => [g.key, g.label, g.items.map((i) => i.id)]),
      [
        ["today", "오늘", ["a", "b"]],
        ["week", "이번 주", ["c"]],
        ["earlier", "이전", ["d"]],
      ],
    );
    assert.deepEqual(splitByGroup([]), []);
  });
});
