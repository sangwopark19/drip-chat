/*
 * 재방문 집계의 항목과 광고 재개 판단 (서버·클라이언트 공용, 순수 함수). 저장은 lib/reader-daily.ts가 한다.
 */

/** reader_daily.metric. 앞 묶음은 가입한 날, 나머지는 그 일이 있었던 날에 붙는다. */
export const READER_METRICS = [
  "signups", "chatted", "returned", "chatted_returned",
  "active", "replies", "guest_replies",
  "spent", "spent_back", "spent_paid", "spent_next",
  "mail_asked", "mail_asked_back", "mail_test", "mail_test_back", "mail_control", "mail_control_back",
] as const;
export type ReaderMetric = (typeof READER_METRICS)[number];

export type ReaderDay = { day: string } & Partial<Record<ReaderMetric, number>>;

/** 아직 집계하지 않은 날은 0이 아니라 빈 값이므로 더하지 않는다. */
export function sumMetric(days: ReaderDay[], metric: ReaderMetric) {
  return days.reduce((sum, row) => sum + (row[metric] ?? 0), 0);
}

export type Goal = {
  key: "return" | "trial" | "cost" | "after";
  label: string;
  /** 화면에 적는 목표 */
  target: string;
  /** 지금 값. 셀 수 없으면 null */
  value: string | null;
  /** 값이 나온 근거 */
  detail: string;
  /** wait: 표본이 모자라 아직 판단하지 않는다 */
  state: "met" | "short" | "wait";
};

export type GoalInput = {
  signups: number;
  returned: number;
  adVisitors: number;
  adStarted: number;
  adSignups: number;
  /** 저장된 광고비. 하나도 없으면 null */
  adSpend: number | null;
  /** 광고 방문이 있던 날의 광고비가 모두 저장됐는지 */
  costComplete: boolean;
  /** 최근 기간과 그 앞 같은 길이의 기간 */
  spent: { recent: number; recentNext: number; before: number; beforeNext: number };
};

/** 광고 재개 조건. 업계 평균이 아니라 다음 실험을 판단하려고 정한 내부 기준이다. */
export const AD_GOALS = { returnRate: 0.2, trialRate: 0.15, signupCost: 10_000 } as const;
/** 이보다 적으면 한두 명에 비율이 크게 흔들려 판단하지 않는다. */
export const GOAL_SAMPLE = { signups: 30, adVisitors: 300, adSignups: 10, spent: 20 } as const;

const percent = (part: number, whole: number) => (whole > 0 ? `${((100 * part) / whole).toFixed(1)}%` : null);
const count = (n: number) => n.toLocaleString("ko-KR");

export function adGoals(input: GoalInput): Goal[] {
  const { signups, returned, adVisitors, adStarted, adSignups, adSpend, costComplete, spent } = input;
  const signupCost = adSpend === null || !adSignups ? null : Math.round(adSpend / adSignups);
  const judge = (enough: boolean, met: boolean): Goal["state"] => (!enough ? "wait" : met ? "met" : "short");
  const now = spent.recent ? spent.recentNext / spent.recent : 0;
  const past = spent.before ? spent.beforeNext / spent.before : 0;
  return [
    {
      key: "return", label: "가입 다음 날 재대화", target: "20% 이상", value: percent(returned, signups),
      detail: `${count(returned)}/${count(signups)}명`,
      state: judge(signups >= GOAL_SAMPLE.signups, returned / Math.max(1, signups) >= AD_GOALS.returnRate),
    },
    {
      key: "trial", label: "광고 방문 → 체험", target: "15% 이상", value: percent(adStarted, adVisitors),
      detail: `${count(adStarted)}/${count(adVisitors)}명`,
      state: judge(adVisitors >= GOAL_SAMPLE.adVisitors, adStarted / Math.max(1, adVisitors) >= AD_GOALS.trialRate),
    },
    {
      key: "cost", label: "가입당 광고비", target: "10,000원 이하", value: signupCost === null ? null : `${count(signupCost)}원`,
      detail: signupCost === null ? "기록 없음"
        : `${count(adSpend!)}원 / ${count(adSignups)}명${costComplete ? "" : " · 빠진 날 있음"}`,
      state: judge(signupCost !== null && costComplete && adSignups >= GOAL_SAMPLE.adSignups, (signupCost ?? Infinity) <= AD_GOALS.signupCost),
    },
    {
      key: "after", label: "소진 뒤 결제·다음 날 복귀", target: "증가", value: percent(spent.recentNext, spent.recent),
      detail: `${count(spent.recentNext)}/${count(spent.recent)}번`
        + (spent.before ? ` · 이전 ${percent(spent.beforeNext, spent.before)}` : ""),
      state: judge(spent.recent >= GOAL_SAMPLE.spent && spent.before >= GOAL_SAMPLE.spent, now > past),
    },
  ];
}
