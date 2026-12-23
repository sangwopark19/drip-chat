import assert from "node:assert/strict";
import { test } from "node:test";
import { Solar } from "lunar-javascript";
import { kstToUtc, lunarToSolar, termsAround, utcToKst } from "./calendar";
import { BRANCHES, branchRelation, computeSaju, fourPillars, STEMS, tenGod } from "./saju";
import { computeStar, SIGNS } from "./star";
import { drawTarot } from "./tarot";

const HANJA: Record<string, string> = { 甲: "갑", 乙: "을", 丙: "병", 丁: "정", 戊: "무", 己: "기", 庚: "경", 辛: "신", 壬: "임", 癸: "계",
  子: "자", 丑: "축", 寅: "인", 卯: "묘", 辰: "진", 巳: "사", 午: "오", 未: "미", 申: "신", 酉: "유", 戌: "술", 亥: "해" };
const korean = (text: string) => [...text].map((c) => HANJA[c]).join("");
const birth = (y: number, m: number, d: number, hh: number | null = null, mm = 0) => ({ y, m, d, hh, mm });

test("2000년 1월 1일은 무오일이다", () => {
  assert.equal(fourPillars(birth(2000, 1, 1)).day.name, "무오");
});

test("연주와 월주는 입춘 시각(2024년 2월 4일 17시 27분)에 바뀐다", () => {
  assert.equal(fourPillars(birth(2024, 2, 4, 17, 20)).year.name, "계묘");
  assert.equal(fourPillars(birth(2024, 2, 4, 17, 35)).year.name, "갑진");
  assert.equal(fourPillars(birth(2024, 2, 4, 17, 35)).month.name, "병인");
});

test("2027년 입춘은 한국 시각 2월 4일 10시 46분이다", () => {
  const term = termsAround(2027).find((t) => t.name === "立春" && utcToKst(t.at).y === 2027)!;
  assert.deepEqual(utcToKst(term.at), { y: 2027, m: 2, d: 4, hh: 10, mm: 46 });
});

test("만세력 라이브러리와 네 기둥이 400개 날짜에서 같다", () => {
  let seed = 7;
  const random = (n: number) => (seed = (seed * 1103515245 + 12345) % 2147483648) % n;
  for (let checked = 0; checked < 400; ) {
    const [y, m, d, hh, mm] = [1950 + random(60), 1 + random(12), 1 + random(28), random(23), random(60)];
    const at = kstToUtc(y, m, d, hh, mm);
    // 라이브러리는 중국 시각으로 절기를 가르므로 절기 앞뒤는 뺀다.
    if (termsAround(y).some((t) => Math.abs(t.at - at) < 36 * 3_600_000)) continue;
    const mine = fourPillars(birth(y, m, d, hh, mm), { lonCorrect: false, jasi: "split" });
    const book = Solar.fromYmdHms(y, m, d, hh, mm, 0).getLunar().getEightChar();
    assert.deepEqual([mine.year.name, mine.month.name, mine.day.name, mine.hour!.name],
      [book.getYear(), book.getMonth(), book.getDay(), book.getTime()].map(korean), `${y}-${m}-${d} ${hh}:${mm}`);
    checked++;
  }
});

test("2027년 정화는 일간마다 정해진 십신이 된다", () => {
  assert.deepEqual(STEMS.map((_, i) => tenGod(i, 3)), ["상관", "식신", "겁재", "비견", "정인", "편인", "정관", "편관", "정재", "편재"]);
});

test("미토와 일지의 관계는 열두 지지마다 하나다", () => {
  const relation = Object.fromEntries(BRANCHES.map((b, i) => [b, branchRelation(i)]));
  assert.deepEqual(relation, { 자: "해원진", 축: "충", 인: "무난", 묘: "반합", 진: "무난", 사: "무난", 오: "육합", 미: "같은글자", 신: "무난", 유: "무난", 술: "형", 해: "반합" });
});

test("태어난 시각은 서울 경도에 맞추고 밤 11시부터 다음 날로 본다", () => {
  // 00:20은 32분을 당기면 전날 23:48이고, 다음 날로 보므로 일주는 그대로다.
  const midnight = fourPillars(birth(1995, 6, 10, 0, 20));
  assert.equal(midnight.day.name, fourPillars(birth(1995, 6, 10, 12)).day.name);
  assert.equal(midnight.hour!.branch, 0);
  // 23:20은 22:48이라 아직 그날 해시다.
  assert.equal(fourPillars(birth(1995, 6, 10, 23, 20)).day.name, midnight.day.name);
  assert.equal(fourPillars(birth(1995, 6, 10, 23, 40)).day.name, fourPillars(birth(1995, 6, 11, 12)).day.name);
});

test("시각이나 성별을 모르면 시주와 대운을 비운다", () => {
  const r = computeSaju({ ...birth(1993, 8, 21), gender: "" });
  assert.equal(r.pillars.hour, null);
  assert.equal(r.daewoon, null);
  assert.equal(r.elements.reduce((a, b) => a + b), 6);
  assert.ok(computeSaju({ ...birth(1993, 8, 21, 9), gender: "female" }).daewoon!.start >= 1);
});

test("음력과 윤달을 양력으로 바꾸고 없는 날짜는 거른다", () => {
  assert.deepEqual(lunarToSolar(2027, 1, 1, false), { y: 2027, m: 2, d: 7 });
  assert.deepEqual(lunarToSolar(2023, 2, 1, true), { y: 2023, m: 3, d: 22 });
  assert.equal(lunarToSolar(2024, 2, 1, true), null);
  assert.equal(lunarToSolar(2027, 1, 30, false), null);
});

test("별자리는 해가 옮겨 가는 시각으로 가르고, 시각을 모르는 경계일은 알린다", () => {
  const name = (...b: Parameters<typeof birth>) => SIGNS[computeStar(birth(...b)).sign].name;
  assert.equal(name(1995, 3, 10), "물고기자리");
  assert.equal(name(1995, 1, 5), "염소자리");
  assert.deepEqual(computeStar(birth(2001, 3, 20)), { sign: 11, cusp: true });
  // 2001년 춘분은 한국 시각 3월 20일 22시 31분
  assert.equal(name(2001, 3, 20, 22, 0), "물고기자리");
  assert.equal(name(2001, 3, 20, 23, 0), "양자리");
});

test("타로는 같은 날, 같은 고민, 같은 사람이면 같은 세 장이다", () => {
  const draw = (over = {}) => drawTarot({ day: "2027-01-01", topic: "마음", owner: "a", secret: "s", ...over }).cards;
  assert.deepEqual(draw(), draw());
  assert.equal(new Set(draw()).size, 3);
  const others = Array.from({ length: 300 }, (_, i) => draw({ owner: String(i) }));
  assert.equal(new Set(others.flat()).size, 22);
  assert.notDeepEqual(draw({ day: "2027-01-02" }), draw());
});
