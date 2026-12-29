"use client";

import { useSearchParams } from "next/navigation";
import { AdCost } from "@/components/admin/analytics/ad-cost";
import { num } from "@/components/admin/format";
import { adminHref, EmptyState, FilterChips } from "@/components/admin/ui";
import type { AnalyticsPeriod } from "@/lib/queries/analytics";
import type { Entry, Cohort } from "@/lib/queries/reader-funnel";
import { cost, Facts, money, ms, perHundred, ratio } from "./reader-facts";

const path = "/admin/analytics/readers";
const splits = { source: "매체·소재", screen: "기기", day: "날짜" } as const;
const splitKeys = Object.keys(splits) as (keyof typeof splits)[];

function useSplit() {
  const by = useSearchParams().get("by");
  return splitKeys.find(key => key === by) ?? "source";
}

export function ReaderPeriod({ period, choices }: {
  period: AnalyticsPeriod; choices: { key: AnalyticsPeriod; label: string }[];
}) {
  const split = useSplit();
  return <FilterChips label="조회 기간" items={choices.map(p => ({
    label: p.label, href: adminHref(path, { period: p.key, by: split }), active: period === p.key,
  }))} />;
}

export function ReaderBreakdown({ period, groups, names }: {
  period: AnalyticsPeriod;
  groups: { split: keyof typeof splits; more: boolean; rows: { label: string; entry?: Entry; cohort?: Cohort }[] }[];
  names: Map<string, string>;
}) {
  const split = useSplit();
  const { rows, more } = groups.find(group => group.split === split)!;
  return <>
    <FilterChips local label="분류 기준" items={splitKeys.map(key => ({
      label: splits[key], href: adminHref(path, { period, by: key }), active: key === split,
    }))} />
    {!rows.length && <EmptyState>이 기간에 집계할 방문 또는 가입이 없어요.</EmptyState>}
    {rows.map(({ label, entry, cohort }) => <Breakdown key={split + label} name={names.get(label)} entry={entry} cohort={cohort} />)}
    {more && <p className="text-xs text-muted-foreground">가입이 많은 순으로 100개까지 표시해요.</p>}
  </>;
}

function Breakdown({ entry: e, cohort: c, name }: { entry?: Entry; cohort?: Cohort; name?: string }) {
  return (
    <details className="rounded-xl border bg-card px-4 py-3">
      <summary className="cursor-pointer text-sm">
        <span className="font-semibold [overflow-wrap:anywhere]">{name ?? e?.label ?? c?.label}</span>
        {name && <span className="mt-1 block text-xs text-muted-foreground [overflow-wrap:anywhere]">{e?.label ?? c?.label}</span>}
        <span className="mt-1 block text-xs text-muted-foreground tabular-nums">
          방문 {num(e?.browsers ?? 0)} · 가입 {num(c?.members ?? 0)} · 새 답변 {num(c?.answered ?? 0)} · 이관 후 새 답변 {num(c?.transferReply ?? 0)} · 첫 충전 {num(c?.buyers ?? 0)}
        </span>
      </summary>
      {e && <>
        <h3 className="mt-5 mb-3 text-xs font-semibold">방문 브라우저</h3>
        <Facts items={[
          ["첫 조작", e.interaction], ["첫 대사 전체 표시", e.opening], ["체험 입력창", e.input], ["추천 답장 표시", e.suggestions],
          ["입력창 표시까지", ms(e.inputMs)], ["첫 전송", e.send], ["추천 답장 사용", e.suggested],
          ["첫 답변 표시", e.reply], ["5회 표시", e.five], ["가입 안내", e.prompt],
          ["5회 후 가입 선택", e.promptSignup], ["5회 후 로그인 선택", e.promptLogin],
          ["외부 열기·주소 복사", e.switched], ["이어가기 번호 복사", e.codeCopied], ["외부 인증 화면", e.resumed], ["인증 화면 전체", e.signup],
          ["카카오 시작", e.kakao], ["Google 시작", e.google], ["Apple 시작", e.apple],
          ["간편 가입 동의 화면", e.consent], ["이관 요청", e.login], ["자동 복귀", e.automatic], ["다른 브라우저에서 자동 복귀", e.passed],
          ["번호 요청", e.challenge], ["번호 복귀", e.recovered], ["만료·이관 불가", e.expired + e.blocked],
        ]} />
      </>}
      {c && <>
        <h3 className="mt-5 mb-3 text-xs font-semibold">신규 계정</h3>
        <Facts items={[
          ["타인 작품 전송", c.sent], ["답변 성공", c.answered], ["같은 방 5회", c.five],
          ["체험 이관", c.transfer], ["이관 후 새 전송", c.transferSent], ["이관 후 새 답변", c.transferReply],
          ["방문 100개당 이관 후 새 답변", perHundred(c.linkedReply,e?.browsers ?? 0)],
          ["다음 날 재대화", ratio(c.returned,c.activeD1)], ["충전 제안", c.offered],
          ["상품 선택", c.selected], ["결제 동의", c.accepted], ["주문", c.ordered],
          ["7일 첫 충전", ratio(c.bought7,c.ready7)], ["30일 재충전", ratio(c.repeat30,c.ready30)], ["유료분 사용", c.used],
          ["첫 충전 순액", money(c.firstNet)], ["누적 충전 순액", money(c.net)], ["대화방 원가", cost(c.usd)],
          ["첫 충전 전 원가", cost(c.priorCost)], ["미충전자 원가", cost(c.unpaidCost)], ["정산 안분 추정", `${num(Math.round(c.makerStars))}플로린`],
        ]} />
        {c.dimension === "source" && <AdCost signups={c.members} chats={c.answered} payers={c.buyers} />}
      </>}
    </details>
  );
}
