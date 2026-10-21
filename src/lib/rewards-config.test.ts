import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { CHECKIN_REWARD } from "@/lib/config";
import {
  checkinRewardFor,
  DEFAULT_ROULETTE_SLOTS,
  DEFAULT_STREAK_BONUSES,
  formatRouletteSlots,
  formatStreakBonuses,
  nextStreakBonus,
  parseRouletteSlots,
  parseStreakBonuses,
  rouletteSummary,
} from "@/lib/rewards-config";

describe("룰렛 칸 형식", () => {
  it("기본값을 읽고 같은 형식으로 다시 쓴다", () => {
    const parsed = parseRouletteSlots(DEFAULT_ROULETTE_SLOTS);
    assert.ok(parsed.ok);
    assert.equal(parsed.value.length, 7);
    assert.deepEqual(parsed.value[6], { amount: 10000, weight: 0.5 });
    assert.equal(formatRouletteSlots(parsed.value), DEFAULT_ROULETTE_SLOTS);
  });

  it("기본값의 한 번 평균은 약 380드립, 최대 10,000드립이다", () => {
    const parsed = parseRouletteSlots(DEFAULT_ROULETTE_SLOTS);
    assert.ok(parsed.ok);
    const { expected, max } = rouletteSummary(parsed.value);
    assert.equal(Math.round(expected), 380);
    assert.equal(max, 10000);
  });

  it("줄바꿈·공백을 허용하고 형식이 틀리면 거절한다", () => {
    assert.ok(parseRouletteSlots("10 : 50\n20:50").ok);
    for (const bad of ["", "100:40", "100", "100:40, abc:1", "0:10, 5:5", "10:0, 20:1", "10:1.234, 20:1", "1.5:1, 2:1", "10:1:2, 20:1"]) {
      assert.equal(parseRouletteSlots(bad).ok, false, bad);
    }
    const many = Array.from({ length: 13 }, (_, i) => `${i + 1}:1`).join(",");
    assert.equal(parseRouletteSlots(many).ok, false);
  });
});

describe("연속 출석 보너스 형식", () => {
  it("기본값을 읽고 일수 순으로 정리한다", () => {
    const parsed = parseStreakBonuses("7:700, 3:200");
    assert.ok(parsed.ok);
    assert.deepEqual(parsed.value, [
      { day: 3, bonus: 200 },
      { day: 7, bonus: 700 },
    ]);
    assert.equal(formatStreakBonuses(parsed.value), DEFAULT_STREAK_BONUSES);
  });

  it("1일·중복 일수·0 보너스를 거절한다", () => {
    for (const bad of ["", "1:100", "3:200, 3:300", "3:0", "3:-1", "400:10"]) {
      assert.equal(parseStreakBonuses(bad).ok, false, bad);
    }
  });
});

describe("출석 보상", () => {
  const bonuses = [
    { day: 3, bonus: 200 },
    { day: 7, bonus: 700 },
  ];

  it("연속 출석 보너스가 꺼져 있으면(빈 목록) 기본 보상만 준다", () => {
    assert.deepEqual(checkinRewardFor(21, false, []), { base: CHECKIN_REWARD, streakBonus: 0, plus: 0, total: CHECKIN_REWARD });
    assert.equal(nextStreakBonus(2, []), null);
  });

  it("켜져 있으면 배수가 되는 날 더하고, 겹치는 날은 합친다", () => {
    assert.equal(checkinRewardFor(3, false, bonuses).streakBonus, 200);
    assert.equal(checkinRewardFor(21, false, bonuses).streakBonus, 900);
    assert.equal(checkinRewardFor(4, false, bonuses).streakBonus, 0);
    assert.deepEqual(nextStreakBonus(5, bonuses), { inDays: 1, day: 6, bonus: 200 });
    assert.deepEqual(nextStreakBonus(20, bonuses), { inDays: 1, day: 21, bonus: 900 });
  });
});
