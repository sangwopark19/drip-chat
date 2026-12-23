import assert from "node:assert/strict";
import { test } from "node:test";
import { PIECES } from "./pieces";
import { LINES } from "./pieces/lines";
import { buildReading, readingFacts, type FortuneFacts } from "./reading";
import { inventsGanji } from "./reply";
import { computeSaju, ELEMENTS, STEMS, TEN_GODS } from "./saju";
import { FORTUNE_FROM, FORTUNE_UNTIL, fortuneState, TAROT_TOPICS } from "./shared";
import { SIGNS } from "./star";
import { CARDS, POSITIONS } from "./tarot";

const cross = (a: readonly (string | number)[], b: readonly string[], f: (a: string | number, b: string) => string) => a.flatMap((x) => b.map((y) => f(x, y)));
const signs = SIGNS.map((s) => s.name);
const numbers = CARDS.map((_, i) => i);
/** [묶음, 가장 짧은 길이, 가장 긴 길이, 번호] */
const SPEC: [string, number, number, string[]][] = [
  ["A", 300, 400, cross(STEMS, ["신강", "중화", "신약"], (a, b) => `A-${a}-${b}`)],
  ["B", 150, 200, cross(ELEMENTS, ["많음", "없음"], (a, b) => `B-${a}-${b}`)],
  ["C", 150, 200, cross(["비겁", "식상", "재성", "관성", "인성"], ["많음", "없음"], (a, b) => `C-${a}-${b}`)],
  ["D", 200, 300, ELEMENTS.map((e) => `D-${e}`)],
  ["E", 400, 500, TEN_GODS.map((g) => `E-${g}`)],
  ["F", 200, 300, ["충", "형", "육합", "반합", "해원진", "같은글자", "무난"].map((r) => `F-${r}`)],
  ["G", 150, 200, cross(["일과공부", "재물", "사람과연애", "마음가짐"], TEN_GODS, (a, b) => `G-${a}-${b}`)],
  ["H", 100, 150, ["도움", "막음", "섞임"].map((r) => `H-${r}`)],
  ["I", 200, 300, [...TEN_GODS.map((g) => `I-${g}`), "I-바뀜"]],
  ["J", 50, 80, TEN_GODS.map((g) => `J-${g}`)],
  ["별1", 200, 300, signs.map((s) => `별1-${s}`)],
  ["별2", 400, 500, signs.map((s) => `별2-${s}`)],
  ["별3", 150, 200, cross(signs, ["일과공부", "돈", "사람과연애", "마음"], (a, b) => `별3-${a}-${b}`)],
  ["별4", 100, 150, signs.map((s) => `별4-${s}`)],
  ["타1", 80, 120, numbers.map((n) => `타1-${n}`)],
  ["타2", 150, 200, cross(numbers, POSITIONS, (a, b) => `타2-${a}-${b}`)],
];

test("조각은 빠지거나 남는 번호가 없고 길이가 맞다", () => {
  for (const [name, min, max, ids] of SPEC)
    for (const id of ids) {
      const { length } = [...(PIECES[id] ?? "")];
      assert.ok(length >= min && length <= max, `${name} ${id}: ${length}자`);
    }
  const expected = new Set(SPEC.flatMap(([, , , ids]) => ids));
  assert.deepEqual(Object.keys(PIECES).filter((id) => !expected.has(id) && !/^(K-|별5-|타3-)/.test(id)), []);
});

test("조각에 줄표, 단정하거나 겁주는 말, 모르는 빈칸이 없다", () => {
  for (const [id, text] of [...Object.entries(PIECES), ...Object.entries(LINES)]) {
    const body = text.replace(/\{(일간|세운십신|용신오행|일지|대운|대운나이|달)\}/g, "");
    assert.doesNotMatch(body, /[\u2014\u2013\u2192]| - |[{}]/, id);
    assert.doesNotMatch(body, /당신|반드시|틀림없이|무조건/, id);
    if (id in PIECES) assert.doesNotMatch(body, /코인|주식|대출|도박|파산|액운|흉하|수술|이별|합격|승진|소송/, id);
  }
});

/** 60년에 걸쳐 고른 사주. 십신, 강약, 관계, 대운이 고루 나온다 */
const sajuFacts: Extract<FortuneFacts, { kind: "saju" }>[] = Array.from({ length: 600 }, (_, i) => ({
  kind: "saju", saju: computeSaju({ y: 1950 + (i % 62), m: 1 + (i % 12), d: 1 + ((i * 7) % 28), hh: i % 5 ? i % 24 : null, mm: 0, gender: (["female", "male", ""] as const)[i % 3] }),
}));

test("어떤 사주도 빈칸 없이 조립되고 십신 열 가지가 모두 나온다", () => {
  for (const facts of sajuFacts) assert.doesNotMatch(JSON.stringify(buildReading(facts, "2027-01-05")), /[{]([가-힣]+)[}]|undefined|NaN/);
  assert.equal(new Set(sajuFacts.map((f) => f.saju.seun.god)).size, 10);
});

test("모든 별자리와 모든 카드가 조립된다", () => {
  signs.forEach((name, sign) => assert.equal(buildReading({ kind: "star", star: { sign, cusp: sign % 2 === 0 } }, "2027-01-05").share.title, name));
  for (const topic of TAROT_TOPICS)
    for (const n of numbers) buildReading({ kind: "tarot", tarot: { topic: topic.id, cards: [n, (n + 1) % 22, (n + 2) % 22] } }, "2027-01-05");
});

test("입춘 전에는 아직 병오년이라는 안내를 붙이고, 입춘부터는 뺀다", () => {
  const months = (day: string) => buildReading(sajuFacts[1], day).months!.length;
  assert.equal(months("2027-02-03"), 13);
  assert.equal(months("2027-02-04"), 12);
});

test("계산 결과와 모델에 넘기는 근거에 생년월일과 태어난 시각이 없다", () => {
  const saju = computeSaju({ y: 1987, m: 11, d: 23, hh: 21, mm: 47, gender: "female" });
  const sent = JSON.stringify(saju) + readingFacts({ kind: "saju", saju }, "2027-01-05");
  assert.doesNotMatch(sent, /1987|11월 23일|11-23|21:47|21시|female/);
});

test("결과에 없는 간지를 말한 답은 거른다", () => {
  const saju = computeSaju({ y: 1996, m: 5, d: 15, hh: 9, mm: 30, gender: "female" });
  const facts: FortuneFacts = { kind: "saju", saju };
  assert.equal(inventsGanji(`손님은 ${saju.pillars.day.name}일주시고, 올해는 정미년입니다.`, facts), false);
  // 무신은 2027년 8월의 간지라 월로는 맞고 해로는 틀리다.
  assert.equal(inventsGanji("8월은 무신월입니다.", facts), false);
  assert.equal(inventsGanji("내년은 무신년이라 다르게 흐릅니다.", facts), true);
  assert.equal(inventsGanji("지금은 임자 대운을 지나고 계십니다.", facts), true);
  assert.equal(inventsGanji("차 한 잔 하시지요. 일주일쯤 쉬어 가셔도 됩니다.", facts), false);
});

test("설정이 켜져 있고 기간 안일 때만 열린다", () => {
  assert.equal(fortuneState(false, "2027-01-10"), "hidden");
  assert.equal(fortuneState(true, "2026-12-31"), "hidden");
  assert.equal(fortuneState(true, FORTUNE_FROM), "open");
  assert.equal(fortuneState(true, FORTUNE_UNTIL), "open");
  assert.equal(fortuneState(true, "2027-02-11"), "ended");
});
