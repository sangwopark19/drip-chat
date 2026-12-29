import { Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { AnalyticsTabs } from "@/components/admin/analytics/parts";
import { num, percent } from "@/components/admin/format";
import { AdminHeader, AdminSection, AdminSkeleton, EmptyState, Panel, Pill, TableFrame, type PillTone } from "@/components/admin/ui";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { AD_DAYS, RETURN_DAYS, returnReport } from "@/lib/queries/return-report";
import { sumMetric, type Goal, type ReaderDay, type ReaderMetric } from "@/lib/reader-metrics";
import { requireAdmin } from "@/lib/session";

export const metadata: Metadata = { title: "재방문" };
const path = "/admin/analytics/return";

const STATE: Record<Goal["state"], { label: string; tone: PillTone }> = {
  met: { label: "충족", tone: "success" },
  short: { label: "미달", tone: "danger" },
  wait: { label: "판단 보류", tone: "default" },
};

const COLUMNS: { metric: ReaderMetric; label: string }[] = [
  { metric: "signups", label: "가입" },
  { metric: "chatted", label: "첫 24시간 대화" },
  { metric: "returned", label: "24~48시간 재대화" },
  { metric: "active", label: "대화한 회원" },
  { metric: "replies", label: "회원 답변" },
  { metric: "guest_replies", label: "비회원 답변" },
  { metric: "spent", label: "무료 소진" },
  { metric: "spent_back", label: "다음 날 복귀" },
  { metric: "spent_paid", label: "소진 뒤 결제" },
];

const MAILS = [
  { label: "직접 신청", count: "mail_asked", back: "mail_asked_back" },
  { label: "자동 · 보냄", count: "mail_test", back: "mail_test_back" },
  { label: "자동 · 안 보냄", count: "mail_control", back: "mail_control_back" },
] as const;

export default function ReturnPage() {
  return (
    <>
      <AdminHeader title="재방문" />
      <AnalyticsTabs active={path} />
      <Suspense fallback={<AdminSkeleton rows={5} />}><Report /></Suspense>
    </>
  );
}

async function Report() {
  await requireAdmin();
  const { days, cohorts, goals, mailEnabled } = await returnReport();
  const met = goals.filter(goal => goal.state === "met").length;
  const chatted = sumMetric(cohorts, "chatted");
  const mails = MAILS.map(row => ({ ...row, total: sumMetric(days, row.count), returned: sumMetric(days, row.back) }));
  return (
    <>
      <AdminSection title={`광고 재개 조건 ${met}/${goals.length}`} description={`재대화·소진 ${RETURN_DAYS}일, 광고 ${AD_DAYS}일 · 내부 기준`}>
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          {goals.map(goal => (
            <Panel key={goal.key} className="flex flex-col gap-1.5">
              <div className="flex items-start justify-between gap-2">
                <span className="text-xs text-muted-foreground">{goal.label}</span>
                <Pill tone={STATE[goal.state].tone} className="shrink-0">{STATE[goal.state].label}</Pill>
              </div>
              <span className="text-xl font-bold tabular-nums">{goal.value ?? "-"}</span>
              <span className="text-xs text-muted-foreground">목표 {goal.target} · {goal.detail}</span>
            </Panel>
          ))}
        </div>
        <p className="text-xs text-muted-foreground">
          첫날 대화한 회원의 재대화 {percent(sumMetric(cohorts, "returned"), chatted)} ({num(sumMetric(cohorts, "returned"))}/{num(chatted)}명)
        </p>
      </AdminSection>

      <AdminSection title="날짜별 기록" description="방을 지우거나 탈퇴해도 바뀌지 않아요. 제작자·내부 계정 제외">
        <Days days={days.slice(0, AD_DAYS)} />
      </AdminSection>

      <AdminSection title="재방문 메일" description={`최근 ${AD_DAYS * 2}일`} action={
        <Link href="/admin/settings" className="inline-flex items-center gap-2 text-sm text-primary hover:underline">
          <Pill tone={mailEnabled ? "success" : "default"}>{mailEnabled ? "켜짐" : "꺼짐"}</Pill>설정
        </Link>
      }>
        <TableFrame>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="px-4">대상</TableHead>
                <TableHead className="text-right">회원</TableHead>
                <TableHead className="text-right">24시간 안 대화</TableHead>
                <TableHead className="pr-4 text-right">비율</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {mails.map(row => (
                <TableRow key={row.count}>
                  <TableCell className="px-4">{row.label}</TableCell>
                  <TableCell className="text-right tabular-nums">{num(row.total)}</TableCell>
                  <TableCell className="text-right tabular-nums">{num(row.returned)}</TableCell>
                  <TableCell className="pr-4 text-right tabular-nums">{percent(row.returned, row.total)}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </TableFrame>
      </AdminSection>

      <Link href="/admin/feedback" className="w-fit text-sm font-medium text-primary hover:underline">대화 의견 보기</Link>
    </>
  );
}

function Days({ days }: { days: ReaderDay[] }) {
  const saved = days.filter(day => COLUMNS.some(({ metric }) => day[metric] !== undefined));
  if (!saved.length) return <EmptyState>매일 아침 9시에 채워져요</EmptyState>;
  return (
    <TableFrame>
      <Table className="min-w-[860px]">
        <TableHeader>
          <TableRow>
            <TableHead className="px-4">날짜</TableHead>
            {COLUMNS.map(column => <TableHead key={column.metric} className="text-right last:pr-4">{column.label}</TableHead>)}
          </TableRow>
        </TableHeader>
        <TableBody>
          {saved.map(day => (
            <TableRow key={day.day}>
              <TableCell className="px-4 tabular-nums">{day.day}</TableCell>
              {COLUMNS.map(({ metric }) => (
                <TableCell key={metric} className="text-right tabular-nums last:pr-4">
                  {day[metric] === undefined ? <span className="text-xs text-muted-foreground">확정 전</span> : num(day[metric])}
                </TableCell>
              ))}
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </TableFrame>
  );
}
