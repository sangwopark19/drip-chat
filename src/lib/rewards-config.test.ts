import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { CHECKIN_REWARD } from "@/lib/config";
import {
  attendanceStamp,
  checkinRewardFor,
  DEFAULT_ATTENDANCE_BONUSES,
  DEFAULT_ROULETTE_SLOTS,
  DEFAULT_STEP_UP_RATES,
  formatAttendanceBonuses,
  formatRouletteSlots,
  formatStepUpRates,
  nextAttendanceBonus,
  parseAttendanceBonuses,
  parseRouletteSlots,
  parseStepUpRates,
  rouletteSummary,
  stepUpRateFor,
} from "@/lib/rewards-config";

describe("룰렛 칸 형식", () => {
  it("기본값을 읽고 같은 형식으로 다시 쓴다", () => {
    const parsed = parseRouletteSlots(DEFAULT_ROULETTE_SLOTS);
    assert.ok(parsed.ok);
    assert.equal(parsed.value.length, 7);
    assert.deepEqual(parsed.value[6], { amount: 1000, weight: 0.5 });
    assert.equal(formatRouletteSlots(parsed.value), DEFAULT_ROULETTE_SLOTS);
  });

  it("기본값의 한 번 평균은 100드립(정책안 v2.8 '기대값 100 안팎'), 최대 1,000드립이다", () => {
    const parsed = parseRouletteSlots(DEFAULT_ROULETTE_SLOTS);
    assert.ok(parsed.ok);
    const { expected, max } = rouletteSummary(parsed.value);
    assert.equal(Math.round(expected), 100);
    assert.equal(max, 1000);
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

describe("누적 출석 보너스 형식", () => {
  it("기본값을 읽고 일수 순으로 정리한다", () => {
    const parsed = parseAttendanceBonuses("28:300, 7:100, 3:50, 14:200, 5:50");
    assert.ok(parsed.ok);
    assert.deepEqual(
      parsed.value.map((b) => b.day),
      [3, 5, 7, 14, 28],
    );
    assert.equal(formatAttendanceBonuses(parsed.value), DEFAULT_ATTENDANCE_BONUSES);
  });

  it("첫 칸·판 밖의 칸·같은 칸 두 번·0 보너스를 거절한다", () => {
    for (const bad of ["", "1:100", "29:100", "7:200, 7:300", "7:0", "7:-1"]) {
      assert.equal(parseAttendanceBonuses(bad).ok, false, bad);
    }
  });
});

describe("충전 스텝업 형식", () => {
  it("기본값을 읽고, 이달 n번째 충전에 가장 가까운 아래 단계 비율을 쓴다", () => {
    const parsed = parseStepUpRates(DEFAULT_STEP_UP_RATES);
    assert.ok(parsed.ok);
    assert.equal(formatStepUpRates(parsed.value), DEFAULT_STEP_UP_RATES);
    assert.deepEqual([1, 2, 3, 4, 9].map((n) => stepUpRateFor(n, parsed.value)), [0, 2, 3, 5, 5]);
  });

  it("첫 충전 단계·25% 초과·소수 둘째 자리를 거절한다", () => {
    for (const bad of ["", "1:2", "2:26", "2:1.25", "2:0", "2:3, 2:4"]) {
      assert.equal(parseStepUpRates(bad).ok, false, bad);
    }
  });
});

describe("출석 보상", () => {
  const bonuses = [
    { day: 7, bonus: 300 },
    { day: 14, bonus: 500 },
    { day: 28, bonus: 700 },
  ];

  it("누적 출석 보너스가 꺼져 있으면(빈 목록) 기본 보상만 준다", () => {
    assert.deepEqual(checkinRewardFor(7, false, []), { base: CHECKIN_REWARD, attendanceBonus: 0, plus: 0, club: 0, welcome: 0, total: CHECKIN_REWARD });
    assert.equal(nextAttendanceBonus(2, []), null);
  });

  it("켜져 있으면 정한 도장을 찍는 날에만 더한다(배수가 아니다)", () => {
    assert.equal(checkinRewardFor(7, false, bonuses).attendanceBonus, 300);
    assert.equal(checkinRewardFor(21, false, bonuses).attendanceBonus, 0);
    assert.equal(checkinRewardFor(28, false, bonuses).attendanceBonus, 700);
    assert.deepEqual(nextAttendanceBonus(5, bonuses), { inDays: 2, day: 7, bonus: 300 });
    assert.deepEqual(nextAttendanceBonus(14, bonuses), { inDays: 14, day: 28, bonus: 700 });
  });

  it("28칸을 채우면 다음 출석부터 1칸으로 돌아가고, 다음 보너스 안내도 새 판으로 이어진다", () => {
    assert.deepEqual([0, 1, 7, 27, 28, 29, 35, 56, 57].map(attendanceStamp), [0, 1, 7, 27, 28, 1, 7, 28, 1]);
    assert.equal(checkinRewardFor(attendanceStamp(35), false, bonuses).attendanceBonus, 300);
    assert.deepEqual(nextAttendanceBonus(28, bonuses), { inDays: 7, day: 7, bonus: 300 });
    assert.deepEqual(nextAttendanceBonus(20, bonuses.slice(0, 1)), { inDays: 15, day: 7, bonus: 300 });
  });

  it("아른 클럽 출석 가산과 웰컴백(기본 보상 2배)을 더한다", () => {
    const r = checkinRewardFor(3, false, [], { club: 50, welcomeMultiplier: 2 });
    assert.deepEqual([r.club, r.welcome, r.total], [50, CHECKIN_REWARD, CHECKIN_REWARD * 2 + 50]);
  });
});
