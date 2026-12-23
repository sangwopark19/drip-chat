import "server-only";
import { PIECES } from "./pieces";
import { LINES } from "./pieces/lines";
import { BRANCHES, ELEMENTS, SAJU_FIELDS, STEMS, TEN_GODS, type PillarView, type SajuResult } from "./saju";
import { FORTUNE_CHARACTERS } from "./characters";
import type { ChartCell, Reading, Section } from "./shared";
import { HOUSES, SIGNS, STAR_FIELDS, type StarResult } from "./star";
import { CARDS, POSITIONS, type TarotResult } from "./tarot";

/* 계산 결과에 맞는 조각을 골라 화면에 그릴 결과로 조립한다. AI는 쓰지 않는다. */

export type FortuneFacts =
  | { kind: "saju"; saju: SajuResult }
  | { kind: "star"; star: StarResult }
  | { kind: "tarot"; tarot: TarotResult };

const FIELD_LABELS: Readonly<Record<string, string>> = {
  일과공부: "일과 공부", 재물: "재물", 돈: "돈", 사람과연애: "사람과 연애", 마음가짐: "마음가짐", 마음: "마음",
};
const RELATIONS: Readonly<Record<string, string>> = {
  충: "서로 부딪치는 충", 형: "서로 긁는 형", 육합: "손을 잡는 육합", 반합: "반쯤 손을 잡는 반합", 해원진: "어긋나기 쉬운 해와 원진",
  같은글자: "같은 글자", 무난: "크게 부딪치지도 합하지도 않는 무난한 사이",
};

function finalConsonant(word: string) {
  const code = word.charCodeAt(word.length - 1) - 0xac00;
  return code >= 0 && code <= 11171 ? code % 28 : 0;
}
const eun = (word: string) => word + (finalConsonant(word) ? "은" : "는");
const ieyo = (word: string) => word + (finalConsonant(word) ? "이에요" : "예요");
const euro = (word: string) => word + (finalConsonant(word) && finalConsonant(word) !== 8 ? "으로" : "로");
const iga = (word: string) => word + (finalConsonant(word) ? "이" : "가");

function find(source: Readonly<Record<string, string>>, id: string) {
  const text = source[id];
  if (!text) throw Error(`운세 조각이 없습니다: ${id}`);
  return text;
}
const line = (id: string) => find(LINES, id);

/** 빈칸을 채운 조각 */
function piece(id: string, blanks: Readonly<Record<string, string>> = {}) {
  return find(PIECES, id).replace(/\{(.+?)\}/g, (whole, key: string) => blanks[key] ?? whole);
}

const blanksOf = (r: SajuResult) => ({
  일간: r.dayMaster.label, 세운십신: r.seun.god, 용신오행: ELEMENTS[r.yongsin], 일지: r.dayBranch,
  대운: r.daewoon?.name ?? "", 대운나이: r.daewoon ? String(r.daewoon.age) : "",
});

function daewoonSection(r: SajuResult): Section {
  const title = "지금 대운";
  const { daewoon } = r;
  if (!daewoon) return { title, body: [{ text: piece("K-성별없음") }] };
  if (daewoon.before) return { title, body: [{ text: `첫 대운은 ${daewoon.start}세부터 ${euro(daewoon.name)} 시작해요.` }] };
  const keys = [`I-${daewoon.god}`, ...(daewoon.changes ? ["I-바뀜"] : [])];
  return {
    title,
    note: `${daewoon.age}세부터 ${daewoon.name} 대운 (${daewoon.god})${daewoon.changes ? ". 올해 대운이 바뀌어요" : ""}`,
    body: keys.map((id) => ({ text: piece(id, blanksOf(r)) })),
  };
}

function sajuSections(r: SajuResult): Section[] {
  const blanks = blanksOf(r);
  const text = (id: string) => ({ text: piece(id, blanks) });
  return [
    { title: "타고난 기질", body: [text(`A-${r.dayMaster.label[0]}-${r.strength}`), ...r.skew.map(text)] },
    {
      title: "2027 정미년 총운",
      note: `정미년의 정화는 ${r.dayMaster.label} 일간에게 ${ieyo(r.seun.god)}. 정미년의 미토와 일지 ${eun(r.dayBranch)} ${ieyo(RELATIONS[r.seun.relation])}.`,
      body: [text(`E-${r.seun.god}`), text(`F-${r.seun.relation}`), text(`H-${r.seun.yongsin}`)],
    },
    { title: "분야별 올해", body: SAJU_FIELDS.map((field) => ({ label: FIELD_LABELS[field], ...text(`G-${field}-${r.seun.god}`) })) },
    daewoonSection(r),
    { title: "도움 되는 기운", note: `용신 ${ELEMENTS[r.yongsin]}`, body: [text(`D-${ELEMENTS[r.yongsin]}`)] },
  ];
}

function sajuReading(r: SajuResult, today: string): Reading {
  const cell = (c: PillarView["stem"]): ChartCell => ({ char: c.char, el: c.el, god: c.god });
  const column = (label: string, p: PillarView | null, me = false) => ({ label, stem: p && cell(p.stem), branch: p && cell(p.branch), me });
  const help = Math.round(r.ratio * 100);
  const quote = line(`1-한마디-${r.seun.god}`);
  const { name } = FORTUNE_CHARACTERS.saju;
  return {
    kind: "saju", greeting: line("1-인사"), line: quote,
    chart: {
      pillars: [column("시", r.pillars.hour), column("일", r.pillars.day, true), column("월", r.pillars.month), column("연", r.pillars.year)],
      elements: ELEMENTS.map((element, i) => ({ name: element, count: r.elements[i] })),
      help,
      summary: `일간 ${r.dayMaster.label}, ${r.strength}. 돕는 힘 ${help}% (55% 이상 신강, 40% 이하 신약)`,
      notes: [...(r.termDay ? [piece("K-절입일")] : []), ...(r.pillars.hour ? [] : [piece("K-시간모름")])],
    },
    sections: sajuSections(r),
    months: [
      // 2027년 입춘(2월 4일) 전에는 아직 병오년이라는 안내를 맨 앞에 둔다.
      ...(today < "2027-02-04" ? [{ label: "", text: piece("K-1월") }] : []),
      ...r.months.map((m) => ({ label: `${m.label} ${m.name}`, text: piece(`J-${m.god}`, { ...blanksOf(r), 달: `${m.label}(${m.name})` }) })),
    ],
    closing: line(`1-맺음-${r.strength}`),
    help: [
      { title: "이렇게 봤어요", lines: [piece("K-계산기준"), "월주는 절기가 드는 시각으로 바꿔요(한국 시간).", "밤 11시부터는 다음 날로 봐요.", "태어난 계절의 추위와 더위(조후)는 따지지 않았어요."] },
      { title: "용어 풀이", lines: [...TEN_GODS, ...ELEMENTS, "강약", "용신", "대운", "세운"].map((term) => piece(`K-용어-${term}`)) },
    ],
    share: { heading: `${iga(name)} 읽은 2027년 사주`, title: `${r.pillars.day.name}일주`, quote },
    stats: { zodiac: r.zodiac, element: ELEMENTS[r.dayMaster.el], time: r.pillars.hour !== null, rule: r.ruleVersion },
  };
}

function starReading({ sign: index, cusp }: StarResult): Reading {
  const sign = SIGNS[index];
  const house = (n: number) => `${n}하우스(${HOUSES[n]})`;
  const quote = line(`2-한마디-${sign.name}`);
  return {
    kind: "star", greeting: line("2-인사"), line: quote,
    sign: {
      name: sign.name, detail: `${sign.from[0]}월 ${sign.from[1]}일 무렵부터. 원소 ${sign.el}, 지배 행성 ${sign.ruler}`,
      notes: cusp ? [piece("별5-경계일")] : [],
    },
    sections: [
      { title: "타고난 별의 성격", body: [{ text: piece(`별1-${sign.name}`) }] },
      {
        title: "2027 총운",
        note: `목성은 상반기에 ${house(sign.jupiter[0])}, 7월 하순부터 ${house(sign.jupiter[1])}. 토성은 한 해 내내 ${house(sign.saturn)}`,
        body: [{ text: piece(`별2-${sign.name}`) }],
      },
      { title: "분야별 올해", body: STAR_FIELDS.map((field) => ({ label: FIELD_LABELS[field], text: piece(`별3-${sign.name}-${field}`) })) },
      { title: "좋은 시기와 행운 키워드", body: [{ text: piece(`별4-${sign.name}`) }] },
    ],
    closing: line("2-맺음"),
    help: [{ title: "보는 법과 용어", lines: ["보는법", "용어-태양별자리", "용어-원소", "용어-목성", "용어-토성", "용어-하우스"].map((id) => piece(`별5-${id}`)) }],
    share: { heading: `${iga(FORTUNE_CHARACTERS.star.name)} 본 2027년 별자리`, title: sign.name, quote },
    stats: { sign: sign.name },
  };
}

function tarotReading({ topic, cards }: TarotResult): Reading {
  return {
    kind: "tarot", greeting: line(`3-도입-${topic}`), line: null,
    cards: cards.map((no, i) => ({ no, name: CARDS[no], position: POSITIONS[i] })),
    sections: cards.map((no, i) => ({ title: `${POSITIONS[i]}: ${CARDS[no]}`, body: [{ text: piece(`타1-${no}`) }, { text: piece(`타2-${no}-${POSITIONS[i]}`) }] })),
    closing: line(`3-맺음-${topic}`),
    help: [{ title: "펼침 안내", lines: ["펼침", "정방향", "하루한번"].map((id) => piece(`타3-${id}`)) }],
    share: { heading: `${iga(FORTUNE_CHARACTERS.tarot.name)} 펼친 2027년 타로`, title: "", quote: `조언 카드는 ${CARDS[cards[2]]}입니다.` },
    stats: { topic },
  };
}

/** today는 한국 날짜. 같은 결과라도 입춘 전후로 달마다 안내가 다르다. */
export function buildReading(facts: FortuneFacts, today: string): Reading {
  if (facts.kind === "saju") return sajuReading(facts.saju, today);
  return facts.kind === "star" ? starReading(facts.star) : tarotReading(facts.tarot);
}

/** 대화 모델에 넘기는 근거. 계산이 끝난 값과 이 결과에 쓰인 풀이만 있고, 생년월일, 태어난 시각, 성별, 이름은 없다. */
export function readingFacts(facts: FortuneFacts, today: string) {
  const reading = buildReading(facts, today);
  const values = facts.kind === "saju"
    ? [
        `사주: ${["year", "month", "day", "hour"].map((key, i) => `${["연주", "월주", "일주", "시주"][i]} ${facts.saju.pillars[key as "hour"]?.name ?? "모름"}`).join(", ")}`,
        reading.chart!.summary,
        `오행 수: ${reading.chart!.elements.map((e) => `${e.name} ${e.count}`).join(", ")}`,
      ]
    : facts.kind === "star"
      ? [`별자리: ${reading.sign!.name}. ${reading.sign!.detail}`]
      : [`고민: ${FIELD_LABELS[facts.tarot.topic]}`, `뽑은 카드: ${reading.cards!.map((c) => `${c.position} ${c.name}`).join(", ")}`];
  const body = reading.sections.map((s) => [`[${s.title}]`, s.note, ...s.body.map((p) => (p.label ? `${p.label}: ${p.text}` : p.text))].filter(Boolean).join("\n"));
  const months = facts.kind === "saju" ? [`[달마다]\n${facts.saju.months.map((m) => `${m.label} ${m.name} ${m.god}`).join(", ")}`] : [];
  return [...values, ...body, ...months].join("\n");
}

/** 결과에 나온 간지와 그 쓰임(정미년, 갑자일주). 대화가 없는 간지를 지어내는지 가리는 데 쓴다. */
export function knownGanji(facts: FortuneFacts) {
  const known = new Set(["정미년", "병오년"]); // 2027년과 입춘 전의 해
  if (facts.kind !== "saju") return known;
  const { pillars: p, daewoon, months } = facts.saju;
  for (const unit of ["년", "연주", "년주"]) known.add(p.year.name + unit);
  for (const unit of ["월", "월주"]) known.add(p.month.name + unit);
  known.add(`${p.day.name}일주`);
  if (p.hour) known.add(`${p.hour.name}시주`);
  if (daewoon) known.add(`${daewoon.name}대운`);
  for (const m of months) known.add(`${m.name}월`);
  return known;
}

/** 간지와 바로 뒤의 쓰임. 띄어 쓴 것도 찾는다 */
export const GANJI_PATTERN = new RegExp(`([${STEMS.join("")}][${BRANCHES.join("")}]) ?(일주|월주|연주|년주|시주|대운|년|월)`, "g");
