import { Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { num, percent } from "@/components/admin/format";
import { AdminHeader, AdminSection, AdminSkeleton, EmptyState, StatCard, TableFrame } from "@/components/admin/ui";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { POINT_NAME, STAR_NAME } from "@/lib/config";
import { adminDashboard } from "@/lib/queries/admin";
import { requireAdmin } from "@/lib/session";

export const metadata: Metadata = { title: "관리자 대시보드" };

export default function AdminDashboardPage() {
  return (
    <>
      <AdminHeader title="대시보드" description="오늘과 최근 7일(오늘 포함, 한국 시간) 운영 지표예요." />
      <Suspense fallback={<AdminSkeleton rows={3} />}>
        <Dashboard />
      </Suspense>
    </>
  );
}

async function Dashboard() {
  await requireAdmin();
  const d = await adminDashboard();
  const { pending } = d;

  return (
    <>
      <AdminSection title="처리 대기">
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-5">
          <StatCard
            label="미처리 신고"
            value={num(pending.reports)}
            sub={`대상 ${num(pending.reportTargets)}건`}
            href="/admin/reports"
            tone={pending.reports ? "warn" : "default"}
          />
          <StatCard
            label="심사 대기 캐릭터"
            value={num(pending.reviews)}
            href="/admin/characters?filter=pending"
            tone={pending.reviews ? "warn" : "default"}
          />
          <StatCard label="성인 인증 대기" value={num(pending.adult)} href="/admin/adult" tone={pending.adult ? "warn" : "default"} />
          <StatCard
            label="정산 신청 대기"
            value={num(pending.payouts)}
            sub={`${num(pending.payoutStars)} ${STAR_NAME}`}
            href="/admin/payouts"
            tone={pending.payouts ? "warn" : "default"}
          />
          <StatCard
            label="태그 제안 대기"
            value={num(pending.tagRequests)}
            href="/admin/tags"
            tone={pending.tagRequests ? "warn" : "default"}
          />
        </div>
      </AdminSection>

      <AdminSection title="이용 지표" description={`기준일 ${d.today}`}>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-4">
          <StatCard label="오늘 가입" value={num(d.signups.today)} sub={`7일 ${num(d.signups.week)} · 전체 ${num(d.signups.total)}`} />
          <StatCard label="오늘 대화한 사용자" value={num(d.activity.activeToday)} sub={`7일 ${num(d.activity.activeWeek)}명`} />
          <StatCard label="오늘 보낸 메시지" value={num(d.activity.messagesToday)} sub={`7일 ${num(d.activity.messagesWeek)}개`} />
          <StatCard label="오늘 이미지 생성" value={num(d.images.today)} sub={`7일 ${num(d.images.week)}장`} />
          <StatCard
            label="오늘 매출"
            value={`${num(d.revenue.today)}원`}
            sub={`7일 ${num(d.revenue.week)}원 · ${num(d.revenue.weekOrders)}건${d.revenue.mockWeek ? ` (모의 ${num(d.revenue.mockWeek)}원 별도)` : ""}`}
            href="/admin/orders?status=paid"
          />
          <StatCard
            label={`오늘 ${POINT_NAME} 사용`}
            value={num(d.drip.paidToday + d.drip.bonusToday)}
            sub={`유료 ${num(d.drip.paidToday)} · 보너스 ${num(d.drip.bonusToday)}`}
          />
          <StatCard
            label={`7일 ${POINT_NAME} 사용`}
            value={num(d.drip.paidWeek + d.drip.bonusWeek)}
            sub={`유료 ${num(d.drip.paidWeek)} · 보너스 ${num(d.drip.bonusWeek)}`}
          />
        </div>
        <p className="text-xs text-muted-foreground">
          대화한 사용자·보낸 메시지는 분기로 복사된 지난 메시지를 빼고 세요. {POINT_NAME} 사용은 환불을 뺀 순사용량이에요(만료·운영자 조정 제외). 매출은 결제 완료 주문 기준이며 모의 결제는 따로 표시해요.
        </p>
      </AdminSection>

      <AdminSection
        title="모델별 사용량 (최근 7일)"
        description="AI 답변 수(분기로 복사된 답변 제외)와 답변 평가(좋아요/아쉬워요)예요."
        action={
          <Link href="/admin/feedback" className="text-sm text-primary hover:underline">
            답변 평가 자세히
          </Link>
        }
      >
        {d.models.length === 0 ? (
          <EmptyState>최근 7일 동안 AI 답변이 없어요.</EmptyState>
        ) : (
          <TableFrame>
            <Table className="min-w-[560px]">
              <TableHeader>
                <TableRow>
                  <TableHead className="px-4">모델</TableHead>
                  <TableHead className="text-right">답변 수</TableHead>
                  <TableHead className="text-right">좋아요</TableHead>
                  <TableHead className="text-right">아쉬워요</TableHead>
                  <TableHead className="pr-4 text-right">좋아요 비율</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {d.models.map((m) => (
                  <TableRow key={m.modelId || "none"}>
                    <TableCell className="px-4">
                      <div className="flex flex-col">
                        <span className="font-medium">{m.name}</span>
                        {m.modelId && m.modelId !== m.name && <code className="text-[11px] text-muted-foreground">{m.modelId}</code>}
                      </div>
                    </TableCell>
                    <TableCell className="text-right tabular-nums">{num(m.replies)}</TableCell>
                    <TableCell className="text-right tabular-nums text-emerald-400">{num(m.likes)}</TableCell>
                    <TableCell className="text-right tabular-nums text-rose-400">{num(m.dislikes)}</TableCell>
                    <TableCell className="pr-4 text-right tabular-nums">{percent(m.likes, m.likes + m.dislikes)}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </TableFrame>
        )}
      </AdminSection>
    </>
  );
}
