import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { requireAdmin } from "@/lib/session";
import { orderRefundDetails } from "@/lib/order-refunds";
import { ORDER_PROVIDER_LABEL } from "@/lib/actions/admin-options";
import { AdminHeader, AdminSkeleton, AdminSection, UserCell } from "@/components/admin/ui";
import { formatDateTime } from "@/components/admin/format";
import { OrderRefundForm, PendingRefundControls } from "@/components/admin/order-refund-form";
import { won } from "@/components/store/format";

export const metadata: Metadata = { title: "주문 환불 관리" };

export default function OrderDetailPage(props: PageProps<"/admin/orders/[id]">) {
  return (
    <Suspense fallback={<AdminSkeleton rows={3} />}>
      <RefundDetail params={props.params} />
    </Suspense>
  );
}

async function RefundDetail({ params }: Pick<PageProps<"/admin/orders/[id]">, "params">) {
  await requireAdmin();
  const { id } = await params;
  const details = await orderRefundDetails(id);
  if (!details) notFound();
  const { order, buyer, terms, history, gateway } = details;
  const pending = history.find((r) => r.status === "pending");
  return (
    <>
      <Link href="/admin/orders" className="text-sm text-primary">
        ← 주문 목록
      </Link>
      <AdminHeader title={order.orderName} description={order.id} />
      <AdminSection className="rounded-2xl border bg-card p-4" title="결제 정보">
        <p>
          {ORDER_PROVIDER_LABEL[order.provider] ?? order.provider}
          {order.auto ? " · 자동 충전" : ""} · {formatDateTime(order.paidAt ?? order.createdAt)}
        </p>
        <p className="mt-2 text-sm">
          원 결제 {won(order.amount)} · 누적 환불 {won(order.refundedAmount)} · 남은 결제 금액 {won(order.amount - order.refundedAmount)}
        </p>
        {buyer ? (
          <UserCell id={buyer.id} name={buyer.name} email={buyer.email} />
        ) : (
          <span className="text-sm text-muted-foreground">탈퇴한 사용자</span>
        )}
      </AdminSection>
      {pending ? (
        <AdminSection className="rounded-2xl border bg-card p-4" title="결제사 결과 확인 필요">
          <p className="mb-3 text-sm">
            {won(pending.amount)} 환불을 요청했어요. {pending.result}
          </p>
          <PendingRefundControls id={pending.id} gatewayError={order.provider !== "mock" && gateway?.canceled === null ? gateway.error : null} />
        </AdminSection>
      ) : (
        order.status === "paid" && (
          <AdminSection className="rounded-2xl border bg-card p-4" title="환불 처리">
            <OrderRefundForm key={history[0]?.id ?? order.id} orderId={order.id} terms={terms} provider={order.provider} gateway={gateway} />
          </AdminSection>
        )
      )}
      {history.length > 0 && (
        <AdminSection className="rounded-2xl border bg-card p-4" title="환불 내역">
          <ul className="divide-y">
            {history.map((r) => (
              <li className="flex flex-col gap-1 py-2 text-sm" key={r.id}>
                <strong>
                  {won(r.amount)} · {{ pending: "결과 확인 중", completed: "환불 완료", failed: "환불 미처리" }[r.status]}
                </strong>
                <span>
                  {r.reason} · {formatDateTime(r.createdAt)}
                </span>
                {r.result && <span className="text-muted-foreground">{r.result}</span>}
              </li>
            ))}
          </ul>
        </AdminSection>
      )}
    </>
  );
}
