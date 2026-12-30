import { shiftDay } from "@/lib/kst-day";

/*
 * 주간 사람 수 집계의 단계 정의와 계산 (순수 함수). 조회는 lib/queries/weekly-funnel.ts.
 */

export type StepKey = "visit" | "send" | "five" | "join" | "chat" | "low" | "select" | "pay" | "paid";
/** 가입 전은 방문 브라우저, 가입 뒤는 회원 계정을 센다. 기기를 바꾼 같은 사람을 추정해 합치지 않는다. */
export type Phase = "before" | "after";

export type Step = {
  key: StepKey;
  label: string;
  hint: string;
  phase: Phase;
  /** 기록을 시작한 한국 날짜. 이 날보다 먼저 끝난 주는 0명이 아니라 '측정 전'이다. */
  since: string;
};

export const STEPS: readonly Step[] = [
  { key: "visit", label: "방문", hint: "그 주에 방문을 시작한 브라우저", phase: "before", since: "2026-11-09" },
  { key: "send", label: "체험 첫 전송", hint: "가입하지 않고 첫 말을 보낸 브라우저", phase: "before", since: "2026-12-21" },
  { key: "five", label: "체험 5회 도달", hint: "무료 답변을 모두 받은 브라우저", phase: "before", since: "2026-12-21" },
  { key: "join", label: "가입", hint: "새로 만든 계정", phase: "after", since: "2026-10-16" },
  { key: "chat", label: "회원 첫 대화", hint: "가입 뒤 처음으로 답변을 받은 회원", phase: "after", since: "2026-10-16" },
  { key: "low", label: "잔액 부족", hint: "남은 답변이 두 번 이하이거나 전송이 막힌 회원", phase: "after", since: "2026-12-21" },
  { key: "select", label: "상품 선택", hint: "대화방이나 상점에서 충전 상품을 고른 회원", phase: "after", since: "2026-12-21" },
  { key: "pay", label: "결제창 열기", hint: "실제 결제 주문을 만든 회원", phase: "after", since: "2026-10-28" },
  { key: "paid", label: "승인", hint: "결제가 승인되고 금액이 남은 회원", phase: "after", since: "2026-10-28" },
];

/** people: 그 주의 고유 인원. moved: 바로 다음 단계로 간 인원. skipped: 다음 단계 없이 더 뒤로 간 인원. */
export type Cell = { people: number; moved: number; skipped: number };
export type Week = {
  /** 월요일과 일요일의 한국 날짜 */
  start: string;
  end: string;
  /** 아직 끝나지 않은 주 */
  current: boolean;
  /** 그 주의 마지막 사람까지 7일을 지켜봤는지 */
  settled: boolean;
  cells: Partial<Record<StepKey, Cell>>;
};

export const EMPTY_CELL: Cell = { people: 0, moved: 0, skipped: 0 };
/** 앞 단계 인원이 이보다 적으면 비율을 쓰지 않는다. 한두 사람에 크게 흔들려 비교할 수 없다. */
export const MIN_RATE_BASE = 30;
/** 다음 단계로 갔는지 지켜보는 기간 */
export const FOLLOW_DAYS = 7;

/** 최근 주부터 월요일 날짜를 센다 */
export function recentWeeks(today: string, count: number): Omit<Week, "cells">[] {
  const weekday = (new Date(`${today}T00:00:00Z`).getUTCDay() + 6) % 7;
  const monday = shiftDay(today, -weekday);
  return Array.from({ length: count }, (_, i) => {
    const start = shiftDay(monday, -7 * i);
    const end = shiftDay(start, 6);
    return { start, end, current: i === 0, settled: shiftDay(end, FOLLOW_DAYS) < today };
  });
}

export const isMeasured = (step: Step, week: Pick<Week, "end">) => step.since <= week.end;

/** 앞 단계에서 이어진 사람. 다음 단계를 건너뛰고 더 뒤로 간 사람도 떠난 것으로 보지 않는다. */
export function passage(step: Step, week: Week) {
  const next = STEPS[STEPS.indexOf(step) + 1];
  if (!next || !isMeasured(step, week) || !isMeasured(next, week)) return null;
  const { people, moved, skipped } = week.cells[step.key] ?? EMPTY_CELL;
  return { from: step, to: next, base: people, moved, skipped, stopped: people - moved - skipped };
}

/** 가입 전과 가입 뒤에서 각각 가장 많은 사람이 멈춘 곳. 방문 수가 훨씬 커서 한데 섞으면 언제나 방문만 나온다. */
export function biggestStop(week: Week, phase: Phase) {
  return STEPS.filter(step => step.phase === phase)
    .flatMap(step => passage(step, week) ?? [])
    .filter(p => p.stopped > 0)
    .reduce<NonNullable<ReturnType<typeof passage>> | null>((worst, p) => (!worst || p.stopped > worst.stopped ? p : worst), null);
}

/** 표본이 작으면 null. 화면은 사람 수만 적는다. */
export const rate = (part: number, base: number) => (base >= MIN_RATE_BASE ? Math.round((part / base) * 100) : null);
