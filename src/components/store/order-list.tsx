import Link from "next/link";
import { RefreshCw } from "lucide-react";
import { companyEmail } from "@/components/legal/company";
import type { getOrders } from "@/lib/queries/wallet";
import { refundDueAt } from "@/lib/refund-policy";
import { cn } from "@/lib/utils";
import { formatDateTime, formatMonthDay, won } from "./format";
import { CancelRefundRequestButton, RefundRequestButton } from "./refund-request";

type OrderRow = Awaited<ReturnType<typeof getOrders>>[number];

const STATUS: Record<string, { label: string; className: string }> = {
  paid: { label: "결제 완료", className: "bg-emerald-500/15 text-emerald-400" },
  partial: { label: "부분 환불", className: "bg-muted text-muted-foreground" },
  pending: { label: "결제 대기", className: "bg-sky-500/15 text-sky-400" },
  failed: { label: "결제 실패", className: "bg-rose-500/15 text-rose-400" },
  canceled: { label: "결제 취소", className: "bg-muted text-muted-foreground" },
};

export function OrderList({ items }: { items: OrderRow[] }) {
  if (items.length === 0) {
    return <p className="rounded-2xl bg-muted/50 p-6 text-center text-sm text-muted-foreground">아직 결제 내역이 없어요.</p>;
  }
  const contactEmail = companyEmail();
  return (
    <ul className="-my-1 divide-y divide-border/60">
      {items.map((o) => {
        // 결제창을 닫고 떠난 주문은 오래 대기 상태로 남는다.
        const status = o.stale ? { label: "미완료", className: "bg-muted text-muted-foreground" } : (STATUS[o.status === "paid" && o.refundedAmount > 0 ? "partial" : o.status] ?? STATUS.pending);
        const method = o.provider === "toss_test" ? "토스 테스트 결제" : o.provider === "mock" ? "모의 결제" : (o.method ?? "카드");
        // 환불 신청: 결제가 끝났고 돌려받을 금액이 남은 주문에서만 받는다. 신청해 둔 주문은 접수 상태와 처리 기한을 보여 준다.
        const store = o.provider === "apple" || o.provider === "play";
        const refundable = !store && o.status === "paid" && o.amount > o.refundedAmount;
        const request = o.refundRequest;
        const requested = refundable && request?.status === "requested" ? request : null;
        const rejected = refundable && request?.status === "rejected" ? request : null;
        return (
          <li key={o.id} className="flex flex-wrap items-center gap-x-3 gap-y-2 py-3">
            <div className="flex min-w-0 flex-1 flex-col gap-0.5">
              <p className="flex flex-wrap items-center gap-1.5 text-sm font-medium">
                <span className="truncate">{o.orderName}</span>
                <span className={cn("rounded-full px-1.5 py-px text-[10px] font-semibold", status.className)}>{status.label}</span>
                {o.auto && (
                  <span className="flex items-center gap-0.5 rounded-full bg-primary/15 px-1.5 py-px text-[10px] font-semibold text-primary">
                    <RefreshCw className="size-2.5" />
                    자동 충전
                  </span>
                )}
              </p>
              <p className="text-xs tabular-nums text-muted-foreground">
                {formatDateTime(o.paidAt ?? o.createdAt)} · {o.kind === "pass" ? "이용권" : "충전"} · {method}
              </p>
              {o.refundedAmount > 0 && <p className="text-xs text-muted-foreground">환불 {won(o.refundedAmount)} · 실결제 {won(o.amount - o.refundedAmount)}</p>}
              {o.status === "failed" && o.failReason && <p className="truncate text-[11px] text-rose-400/80">{o.failReason}</p>}
              {requested && (
                <p className="text-xs text-primary">
                  환불 신청 접수 · 예상 {won(requested.quotedAmount)} · {formatMonthDay(refundDueAt(requested.createdAt))}까지 처리해 드려요
                </p>
              )}
              {rejected && <p className="text-xs text-muted-foreground">환불 신청 반려 · {rejected.reply}</p>}
            </div>
            <div className="flex shrink-0 flex-col items-end gap-1">
              <span className="text-sm font-semibold tabular-nums">{won(o.amount)}</span>
              {o.status === "pending" && (o.provider === "toss" || o.provider === "toss_test") && o.confirming && (
                <Link prefetch={false} className="text-xs text-primary underline" href={"/store/payment/success?orderId=" + encodeURIComponent(o.id)}>승인 결과 확인</Link>
              )}
              {store && o.status === "paid" && <span className="text-xs text-muted-foreground">{method}에서 환불 신청</span>}
              {requested ? (
                <CancelRefundRequestButton id={requested.id} />
              ) : (
                refundable && <RefundRequestButton orderId={o.id} contactEmail={contactEmail} again={!!rejected} />
              )}
            </div>
          </li>
        );
      })}
    </ul>
  );
}
