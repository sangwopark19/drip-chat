import Link from "next/link";
import { Suspense } from "react";
import type { Metadata } from "next";
import { formatDateTime, formatDay, num } from "@/components/admin/format";
import {
  AdminHeader,
  AdminSection,
  AdminSkeleton,
  adminHref,
  EmptyState,
  FilterChips,
  Pager,
  Pill,
  SearchBox,
  TableFrame,
  UserCell,
} from "@/components/admin/ui";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { ORDER_KIND_LABEL, ORDER_PROVIDER_LABEL, ORDER_STATUS_LABEL } from "@/lib/actions/admin-options";
import { firstPayTestMode, paymentProvider } from "@/lib/payments";
import {
  adminOrders,
  adminRefundQueue,
  ORDER_PROVIDERS,
  ORDER_STATUSES,
  param,
  parsePage,
  pick,
  type OrderProviderFilter,
  type OrderStatusFilter,
} from "@/lib/queries/admin";
import { REFUND_DUE_BUSINESS_DAYS } from "@/lib/refund-policy";
import { requireAdmin } from "@/lib/session";

export const metadata: Metadata = { title: "주문 조회" };

const STATUS_TONE = { paid: "success", pending: "warn", failed: "danger", canceled: "default" } as const;

export default function AdminOrdersPage(props: PageProps<"/admin/orders">) {
  return (
    <>
      <AdminHeader title="주문" description="충전·이용권 결제를 조회하고 주문별로 환불을 처리해요." />
      <Suspense fallback={null}>
        <RefundQueue />
      </Suspense>
      <Suspense fallback={<AdminSkeleton rows={1} />}>
        <OrderList searchParams={props.searchParams} />
      </Suspense>
    </>
  );
}

/** 회원이 상점 결제 내역에서 낸 환불 신청 중 처리 대기. 카드 취소는 주문의 환불 관리에서 실행한다 */
async function RefundQueue() {
  await requireAdmin();
  const queue = await adminRefundQueue();
  if (queue.length === 0) return null;
  return (
    <AdminSection
      title={`환불 신청 대기 ${num(queue.length)}건`}
      description={`회원이 앱에서 신청했어요. 받은 날부터 ${REFUND_DUE_BUSINESS_DAYS}영업일 안에 '환불 처리'에서 카드 취소까지 끝내야 해요. 기한은 주말만 빼고 센 날짜라 공휴일이 끼면 실제 기한은 그만큼 뒤예요.`}
    >
      <TableFrame>
        <Table className="min-w-[820px]">
          <TableHeader>
            <TableRow>
              <TableHead className="px-4">신청</TableHead>
              <TableHead>처리 기한</TableHead>
              <TableHead>사용자</TableHead>
              <TableHead>주문</TableHead>
              <TableHead>신청 내용</TableHead>
              <TableHead className="pr-4">처리</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {queue.map((r) => {
              return (
                <TableRow key={r.id}>
                  <TableCell className="px-4 text-xs text-muted-foreground">{formatDateTime(r.createdAt)}</TableCell>
                  <TableCell>
                    <Pill tone={r.overdue ? "danger" : "warn"}>
                      {formatDay(r.due)}
                      {r.overdue ? " 지남" : " 까지"}
                    </Pill>
                  </TableCell>
                  <TableCell>
                    {r.userId ? (
                      <UserCell id={r.userId} name={r.userName ?? ""} email={r.userEmail} />
                    ) : (
                      <span className="text-xs text-muted-foreground">탈퇴한 사용자</span>
                    )}
                  </TableCell>
                  <TableCell>
                    <div className="flex flex-col">
                      <span className="font-medium">{r.orderName}</span>
                      <span className="text-[11px] text-muted-foreground">
                        {ORDER_KIND_LABEL[r.kind] ?? r.kind} · 결제 {num(r.amount)}원
                      </span>
                    </div>
                  </TableCell>
                  <TableCell>
                    <div className="flex max-w-64 flex-col">
                      <span className="tabular-nums">
                        예상 {num(r.quotedAmount)}원{r.kind === "charge" && ` · ${num(r.crowns)}개`}
                        {r.quotedFee > 0 && ` · 수수료 ${num(r.quotedFee)}원`}
                      </span>
                      {r.reason && (
                        <span className="truncate text-[11px] text-muted-foreground" title={r.reason}>
                          {r.reason}
                        </span>
                      )}
                    </div>
                  </TableCell>
                  <TableCell className="pr-4">
                    <Link className="font-medium text-primary underline-offset-4 hover:underline" href={`/admin/orders/${r.orderId}`}>
                      환불 처리
                    </Link>
                  </TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      </TableFrame>
    </AdminSection>
  );
}

async function OrderList({ searchParams }: { searchParams: PageProps<"/admin/orders">["searchParams"] }) {
  await requireAdmin();
  const sp = await searchParams;
  const q = param(sp.q, 100);
  const status = pick(sp.status, ORDER_STATUSES, "all");
  const provider = pick(sp.provider, ORDER_PROVIDERS, "all");
  const page = parsePage(sp.page);
  const { items, hasNext, totals } = await adminOrders({ q, status, provider, page });
  const active = paymentProvider();
  const current = active === "firstpay" && firstPayTestMode() ? "firstpay_test" : active;

  const href = (patch: { status?: OrderStatusFilter; provider?: OrderProviderFilter; page?: number }) => {
    const s = patch.status ?? status;
    const p = patch.provider ?? provider;
    return adminHref("/admin/orders", { q, status: s === "all" ? "" : s, provider: p === "all" ? "" : p, page: patch.page ?? 1 });
  };

  return (
    <>
      <div className="flex flex-col gap-3">
        <SearchBox
          action="/admin/orders"
          q={q}
          placeholder="주문번호, 사용자 이메일·닉네임·ID"
          hidden={{ status: status === "all" ? "" : status, provider: provider === "all" ? "" : provider }}
        />
        <FilterChips
          items={ORDER_STATUSES.map((s) => ({ label: s === "all" ? "전체 상태" : ORDER_STATUS_LABEL[s], href: href({ status: s }), active: s === status }))}
        />
        <FilterChips
          items={ORDER_PROVIDERS.map((p) => ({ label: p === "all" ? "전체 결제사" : ORDER_PROVIDER_LABEL[p], href: href({ provider: p }), active: p === provider }))}
        />
        <p className="text-sm text-muted-foreground">
          조건에 맞는 주문 {num(totals.count)}건 · 결제 완료(토스 심사 제외) {num(totals.paidCount)}건 {num(totals.paidAmount)}원 · 현재 결제사{" "}
          <span className="font-medium text-foreground">
            {current === "none" ? "없음(결제 꺼짐)" : (ORDER_PROVIDER_LABEL[current] ?? current)}
          </span>
        </p>
      </div>

      {items.length === 0 ? (
        <EmptyState>조건에 맞는 주문이 없어요.</EmptyState>
      ) : (
        <TableFrame>
          <Table className="min-w-[900px]">
            <TableHeader>
              <TableRow>
                <TableHead className="px-4">주문</TableHead>
                <TableHead>사용자</TableHead>
                <TableHead className="text-right">금액</TableHead>
                <TableHead>상태</TableHead>
                <TableHead>결제사·수단</TableHead>
                <TableHead>일시</TableHead>
                <TableHead className="pr-4">환불</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {items.map((o) => (
                <TableRow key={o.id}>
                  <TableCell className="px-4">
                    <div className="flex flex-col">
                      <span className="font-medium">
                        {o.orderName}
                        {o.auto && <span className="ml-1 text-xs text-primary">자동 충전</span>}
                      </span>
                      <span className="text-[11px] text-muted-foreground">
                        {ORDER_KIND_LABEL[o.kind] ?? o.kind} · <code>{o.id}</code>
                      </span>
                    </div>
                  </TableCell>
                  <TableCell>
                    {o.userId ? (
                      <UserCell id={o.userId} name={o.userName ?? ""} email={o.userEmail} />
                    ) : (
                      <span className="text-xs text-muted-foreground">탈퇴한 사용자</span>
                    )}
                  </TableCell>
                  <TableCell className="text-right tabular-nums">{num(o.amount)}원</TableCell>
                  <TableCell>
                    <div className="flex flex-col items-start gap-0.5">
                      <Pill tone={STATUS_TONE[o.status as keyof typeof STATUS_TONE] ?? "default"}>{o.refundPending ? "환불 확인 중" : ORDER_STATUS_LABEL[o.status === "paid" && o.refundedAmount > 0 ? "partial" : o.status] ?? o.status}</Pill>
                      {o.refundRequested && <Pill tone="warn">환불 신청</Pill>}
                      {o.refundedAmount > 0 && <span className="text-xs text-muted-foreground">환불 {num(o.refundedAmount)}원</span>}
                      {o.failReason && (
                        <span className="max-w-48 truncate text-[11px] text-rose-400" title={o.failReason}>
                          {o.failReason}
                        </span>
                      )}
                    </div>
                  </TableCell>
                  <TableCell className="text-sm">
                    {ORDER_PROVIDER_LABEL[o.provider] ?? o.provider}
                    {o.method && <span className="text-muted-foreground"> · {o.method}</span>}
                  </TableCell>
                  <TableCell className="pr-4 text-xs text-muted-foreground">
                    <div className="flex flex-col">
                      <span>생성 {formatDateTime(o.createdAt)}</span>
                      {o.paidAt && <span>결제 {formatDateTime(o.paidAt)}</span>}
                    </div>
                  </TableCell>
                  <TableCell className="pr-4">
                    {(o.status === "paid" || o.refundedAmount > 0) && (
                      <Link className="font-medium text-primary underline-offset-4 hover:underline" href={`/admin/orders/${o.id}`}>
                        {o.refundPending ? "결과 확인" : o.refundRequested ? "환불 처리" : o.status === "paid" ? "환불 관리" : "환불 내역"}
                      </Link>
                    )}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </TableFrame>
      )}
      <Pager page={page} hasNext={hasNext} href={(p) => href({ page: p })} />
    </>
  );
}
