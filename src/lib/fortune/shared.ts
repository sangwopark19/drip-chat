/*
 * 아른 새해 운세에서 화면과 서버가 함께 쓰는 값. 브라우저 번들에 들어가므로 조각과 계산은 여기에 두지 않는다.
 * 기획 근거: drip-chat-planning 30_planning/37_새해_운세_사주_모듈.md
 */
export const FORTUNE_KINDS = ["saju", "star", "tarot"] as const;
export type FortuneKind = (typeof FORTUNE_KINDS)[number];

/** 여는 날과 닫는 날(한국 날짜, 닫는 날 포함) */
export const FORTUNE_FROM = "2027-01-01";
export const FORTUNE_UNTIL = "2027-02-10";

/** 하루에 볼 수 있는 결과 수(운세마다 따로)와 결과마다 물어볼 수 있는 횟수 */
export const FORTUNE_LIMITS = { guest: { views: 1, turns: 3 }, member: { views: 5, turns: 15 } } as const;
export const fortuneLimits = (member: boolean) => FORTUNE_LIMITS[member ? "member" : "guest"];
export const QUESTION_MAX = 200;

/** 공유 카드로 들어온 방문을 가리키는 유입 코드와 유입 표시. 공유한 사람을 가리키는 값은 넣지 않는다 (lib/signup-ref.ts) */
export const SHARE_QUERY = "ref=fortune-share&utm_source=share&utm_medium=card&utm_campaign=newyear_saju_2027";

export const TAROT_TOPICS = [
  { id: "일과공부", label: "일과 공부" }, { id: "돈", label: "돈" }, { id: "사람과연애", label: "사람과 연애" }, { id: "마음", label: "마음" },
] as const;

export const FORTUNE_NOTE = "재미로 보는 운세예요. 중요한 결정은 스스로 내려 주세요.";

export type FortuneState = "hidden" | "open" | "ended";

/** 관리자 설정이 켜져 있고 기간 안일 때만 연다. */
export function fortuneState(enabled: boolean, today: string): FortuneState {
  if (!enabled || today < FORTUNE_FROM) return "hidden";
  return today > FORTUNE_UNTIL ? "ended" : "open";
}

export type Paragraph = { label?: string; text: string };
export type Section = { title: string; note?: string; body: Paragraph[] };
export type ChartCell = { char: string; el: number; god: string | null };
export type SajuChart = {
  /** 시, 일, 월, 연 순서. 시각을 모르면 시 칸이 비어 있다 */
  pillars: { label: string; stem: ChartCell | null; branch: ChartCell | null; me?: boolean }[];
  elements: { name: string; count: number }[];
  /** 일간을 돕는 힘(%) */
  help: number;
  summary: string;
  notes: string[];
};
export type TarotCard = { no: number; name: string; position: string };

/** 화면에 그릴 결과. 생년월일, 태어난 시각, 성별은 담지 않는다. */
export type Reading = {
  kind: FortuneKind;
  greeting: string;
  /** 2027년 한마디. 타로는 없다 */
  line: string | null;
  chart?: SajuChart;
  sign?: { name: string; detail: string; notes: string[] };
  cards?: TarotCard[];
  sections: Section[];
  months?: { label: string; text: string }[];
  closing: string;
  help: { title: string; lines: string[] }[];
  /** 공유 카드에 싣는 것 */
  share: { heading: string; title: string; quote: string };
  /** 방문 분석에 남기는 묶은 값 */
  stats: Record<string, string | number | boolean>;
};

/** 결과와 함께 브라우저가 들고 있는 값. pass는 대화를 이어 갈 때 서버에 다시 보내는 서명된 결과다. */
export type FortuneView = {
  reading: Reading;
  pass: string;
  /** 이 결과로 물어본 횟수. 가입하면 한도가 늘어 남은 횟수를 다시 셈한다 */
  turnsUsed: number;
  /** 저장할 수 있는 나이인지. 사주만 쓴다 */
  savable: boolean;
};

export type SajuInput = {
  calendar: "solar" | "lunar";
  y: number; m: number; d: number;
  leap: boolean;
  /** HH:MM. 모르면 null */
  time: string | null;
  gender: "female" | "male" | "";
};
export type StarInput = { y: number; m: number; d: number; time: string | null };
