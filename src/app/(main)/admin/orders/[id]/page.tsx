import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { requireAdmin } from "@/lib/session";
import { orderRefundDetails } from "@/lib/order-refunds";
import { ORDER_PROVIDER_LABEL } from "@/lib/actions/admin-options";
import { AdminHeader, AdminSkeleton, AdminSection, UserCell } from "@/components/admin/ui";
import { formatDateTime, formatDay } from "@/components/admin/format";
import { OrderRefundForm, PendingRefundControls, RejectRefundRequestButton } from "@/components/admin/order-refund-form";
import { won } from "@/components/store/format";
import { POINT_NAME, STAR_NAME } from "@/lib/config";
import { REFUND_DUE_BUSINESS_DAYS, refundDueAt } from "@/lib/refund-policy";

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
  const { order, buyer, terms, history, requests, gateway, rewards } = details;
  const pending = history.find((r) => r.status === "pending");
  // 회원이 앱에서 낸 환불 신청 중 처리 대기(주문마다 하나)
  const asked = requests.find((r) => r.status === "requested");
  const askedDue = asked && refundDueAt(asked.createdAt);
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
        {(rewards.fanStars > 0 || rewards.invite > 0 || rewards.gift > 0) && (
          <p className="mt-2 text-sm text-muted-foreground">
            이 결제로 준 보상:
            {rewards.fanStars > 0 &&
              ` 추천 제작자 팬 유입 ${rewards.fanStars.toLocaleString("ko-KR")}${STAR_NAME}(회수 ${rewards.fanRevoked.toLocaleString("ko-KR")})`}
            {rewards.invite > 0 &&
              ` 친구 초대 보상 ${rewards.invite.toLocaleString("ko-KR")}${POINT_NAME}(남은 ${rewards.inviteLeft.toLocaleString("ko-KR")})`}
            {rewards.gift > 0 &&
              ` 충전 2배 선물 ${rewards.gift.toLocaleString("ko-KR")}${POINT_NAME}(남은 ${rewards.giftLeft.toLocaleString("ko-KR")})`}
            . 환불하면 팬 유입은 환불 비율만큼, 친구 초대 보상과 충전 2배 선물은 전액 환불 때 남은 만큼 회수해요. 이미 교환한 {STAR_NAME}은 잔액이 음수가 될 수 있어요.
          </p>
        )}
        {buyer ? (
          <UserCell id={buyer.id} name={buyer.name} email={buyer.email} />
        ) : (
          <span className="text-sm text-muted-foreground">탈퇴한 사용자</span>
        )}
      </AdminSection>
      {asked && askedDue && (
        <AdminSection className="rounded-2xl border border-amber-500/40 bg-amber-500/5 p-4" title="회원 환불 신청">
          <p className="text-sm">
            {formatDateTime(asked.createdAt)}에 앱에서 신청했어요. 받은 날부터 {REFUND_DUE_BUSINESS_DAYS}영업일인{" "}
            <strong>{formatDay(askedDue)}</strong>까지 환불해야 해요.
          </p>
          <p className="mt-2 text-sm">
            신청할 때 예상 환불 금액 {won(asked.quotedAmount)}
            {order.kind === "charge" && ` · 충전 ${POINT_NAME} ${asked.crowns.toLocaleString("ko-KR")}개`}
            {asked.quotedFee > 0 ? ` · 수수료 ${won(asked.quotedFee)}` : " · 수수료 없음"}
            {asked.quotedBonus > 0 && ` · 남은 보너스 ${asked.quotedBonus.toLocaleString("ko-KR")}개 회수`}
          </p>
          <p className="mt-1 text-sm text-muted-foreground">사유: {asked.reason || "적지 않음"}</p>
          <p className="mt-2 text-xs text-muted-foreground">
            신청한 날을 기준으로 7일 이내인지 계산해요. 신청한 뒤 {POINT_NAME}을 썼다면 남은 수량으로 환불 금액이 줄어요. 아래 &apos;환불 처리&apos;를 끝내면 이
            신청도 완료로 닫히고, 환불할 수 없으면 사유를 적어 반려하세요.
          </p>
          {!pending && (
            <div className="mt-3">
              <RejectRefundRequestButton id={asked.id} />
            </div>
          )}
        </AdminSection>
      )}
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
            <OrderRefundForm
              key={`${history[0]?.id ?? order.id}:${asked?.id ?? ""}`}
              orderId={order.id}
              terms={terms}
              provider={order.provider}
              gateway={gateway}
              requestedCrowns={asked && order.kind === "charge" ? asked.crowns : undefined}
            />
          </AdminSection>
        )
      )}
      {requests.some((r) => r.status !== "requested") && (
        <AdminSection className="rounded-2xl border bg-card p-4" title="지난 환불 신청">
          <ul className="divide-y">
            {requests
              .filter((r) => r.status !== "requested")
              .map((r) => (
                <li className="flex flex-col gap-1 py-2 text-sm" key={r.id}>
                  <strong>
                    예상 {won(r.quotedAmount)} · {{ completed: "환불 완료", rejected: "반려", canceled: "회원이 취소" }[r.status as "completed" | "rejected" | "canceled"]}
                  </strong>
                  <span>
                    {r.reason || "사유 없음"} · 신청 {formatDateTime(r.createdAt)}
                    {r.handledAt && ` · 처리 ${formatDateTime(r.handledAt)}`}
                  </span>
                  {r.reply && <span className="text-muted-foreground">반려 사유: {r.reply}</span>}
                </li>
              ))}
          </ul>
        </AdminSection>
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
