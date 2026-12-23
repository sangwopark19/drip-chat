import { kstToUtc, termsAround, utcToKst, ZHONG, type BirthMoment } from "./calendar";

/*
 * 별자리. 태어난 날 해가 있던 별자리만 본다. 2027년 목성과 토성의 자리는 고정값이다.
 * 기준은 기획 저장소 제작_방안.md §8. 경계 무렵은 해가 별자리를 옮기는 시각(중기)으로 가린다.
 */
export const SIGNS = [
  { name: "양자리", from: [3, 21], el: "불", ruler: "화성", jupiter: [5, 6], saturn: 1 },
  { name: "황소자리", from: [4, 20], el: "흙", ruler: "금성", jupiter: [4, 5], saturn: 12 },
  { name: "쌍둥이자리", from: [5, 21], el: "공기", ruler: "수성", jupiter: [3, 4], saturn: 11 },
  { name: "게자리", from: [6, 22], el: "물", ruler: "달", jupiter: [2, 3], saturn: 10 },
  { name: "사자자리", from: [7, 23], el: "불", ruler: "태양", jupiter: [1, 2], saturn: 9 },
  { name: "처녀자리", from: [8, 23], el: "흙", ruler: "수성", jupiter: [12, 1], saturn: 8 },
  { name: "천칭자리", from: [9, 23], el: "공기", ruler: "금성", jupiter: [11, 12], saturn: 7 },
  { name: "전갈자리", from: [10, 23], el: "물", ruler: "명왕성", jupiter: [10, 11], saturn: 6 },
  { name: "궁수자리", from: [11, 23], el: "불", ruler: "목성", jupiter: [9, 10], saturn: 5 },
  { name: "염소자리", from: [12, 22], el: "흙", ruler: "토성", jupiter: [8, 9], saturn: 4 },
  { name: "물병자리", from: [1, 20], el: "공기", ruler: "천왕성", jupiter: [7, 8], saturn: 3 },
  { name: "물고기자리", from: [2, 19], el: "물", ruler: "해왕성", jupiter: [6, 7], saturn: 2 },
] as const;
export const STAR_FIELDS = ["일과공부", "돈", "사람과연애", "마음"] as const;
export const HOUSES = ["", "나, 첫인상", "돈, 가진 것", "배움, 가까운 나들이", "집, 가족", "연애, 즐거움", "매일 하는 일, 습관",
  "짝, 함께하는 일", "속얘기, 같이 쓰는 돈", "먼 여행, 공부", "일, 평판", "친구, 모임", "쉼, 마음 정리"] as const;

/** 대화와 화면이 함께 쓰는 결과. 생년월일은 담지 않는다. */
export type StarResult = {
  sign: number;
  /** 별자리가 바뀌는 무렵에 태어났는데 시각을 몰라 날짜표로 골랐다 */
  cusp: boolean;
};

function byDate(m: number, d: number) {
  const day = m * 100 + d;
  const starts = SIGNS.map((s, i) => ({ i, at: s.from[0] * 100 + s.from[1] })).filter((s) => s.at <= day);
  return starts.length ? starts.reduce((a, b) => (b.at > a.at ? b : a)).i : 9; // 1월 19일까지는 염소자리
}

export function computeStar(input: BirthMoment): StarResult {
  const nearChange = termsAround(input.y).some((t) => {
    if (!(t.name in ZHONG)) return false;
    const k = utcToKst(t.at);
    return k.y === input.y && k.m === input.m && Math.abs(k.d - input.d) <= 1;
  });
  if (input.hh === null) return { sign: byDate(input.m, input.d), cusp: nearChange };
  const at = kstToUtc(input.y, input.m, input.d, input.hh, input.mm);
  const last = termsAround(input.y).filter((t) => t.name in ZHONG && t.at <= at).at(-1)!;
  return { sign: ZHONG[last.name], cusp: false };
}
