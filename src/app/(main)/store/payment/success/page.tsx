import { Suspense } from "react";
import type { Metadata } from "next";
import { PageFrame } from "@/components/layout/page-header";
import { giftTitle, giftUntil } from "@/components/store/charge-preview";
import { formatDay, formatDateTime, won } from "@/components/store/format";
import { GiftAmount, GiftTicket } from "@/components/store/gift-ticket";
import { PaymentResult, PaymentResultSkeleton, ResultRows } from "@/components/store/payment-result";
import { ReportPayResult } from "@/components/store/report-pay-result";
import { RefreshOnMount } from "@/components/store/refresh-on-mount";
import { ReportPurchase } from "@/components/store/report-purchase";
import { roomReturnAction } from "@/lib/chat/room-wallet";
import { CHARGE_PRODUCTS, POINT_NAME } from "@/lib/config";
import { orderGift } from "@/lib/coupon-gifts";
import { confirmTossPayment } from "@/lib/toss-approval";
import { isTossOrder } from "@/lib/toss-review";
import { failReasonText } from "@/lib/pay-fail";
import { payMethodOf } from "@/lib/pay-methods";
import { REAL_WEB_PROVIDERS, TEST_ORDER_PROVIDERS } from "@/lib/payment-types";
import { PaymentError, recoverStaleFirstPayOrder } from "@/lib/payments";
import { getOrder, getWalletSummary } from "@/lib/queries/wallet";
import { requireUser } from "@/lib/session";

export const metadata: Metadata = { title: "결제 결과", robots: { index: false }, referrer: "no-referrer" };

export default function PaymentSuccessPage(props: PageProps<"/store/payment/success">) {
  return (
    <PageFrame width="read">
      <Suspense fallback={<PaymentResultSkeleton />}>
        <SuccessContent searchParams={props.searchParams} />
      </Suspense>
    </PageFrame>
  );
}

function pick(value: string | string[] | undefined) {
  return typeof value === "string" ? value : "";
}

/**
 * 결제 결과 화면.
 * - 토스페이먼츠 일반 회원: successUrl(/api/payments/toss/return)에서 승인까지 끝낸 뒤 orderId만 붙여 이리로 보낸다.
 * - 토스페이먼츠 심사 테스트: 쿼리(paymentKey, orderId, amount)를 받아 여기서 주문 금액과 대조한 뒤 승인한다.
 * - 퍼스트페이: returnUrl(/api/payments/firstpay/return)에서 승인까지 끝낸 뒤 orderId만 붙여 이리로 보낸다.
 *   승인을 맡은 요청이 멈춘 주문이면 여기서 망취소로 정리한다(recoverStaleFirstPayOrder).
 * 이미 승인된 주문이면 다시 승인하지 않고 결과만 보여 준다(새로고침해도 안전).
 */
async function SuccessContent({ searchParams }: { searchParams: PageProps<"/store/payment/success">["searchParams"] }) {
  const sp = await searchParams;
  const orderId = pick(sp.orderId);
  const paymentKey = pick(sp.paymentKey);
  const amount = Number(pick(sp.amount));
  const me = await requireUser(`/store/payment/success?${new URLSearchParams({ orderId, paymentKey, amount: pick(sp.amount) })}`);

  const retry = { href: "/store", label: "상점으로" };
  let order = orderId ? await getOrder(me.id, orderId) : null;
  if (!order) {
    return <PaymentResult ok={false} title="주문을 찾을 수 없어요" description="결제 정보가 올바르지 않아요. 다시 시도해 주세요." actions={[retry]} />;
  }

  let error: string | null = null;
  if (order.status === "pending" && !isTossOrder(order.provider)) {
    // 퍼스트페이 승인을 맡은 요청이 멈춘 채 오래 지났으면 망취소로 정리하고 실패로 보여 준다.
    if (await recoverStaleFirstPayOrder(order)) order = (await getOrder(me.id, order.id)) ?? order;
    else error = "결제를 확인하는 중이에요. 잠시 뒤 이 화면을 새로고침하거나 결제 내역에서 확인해 주세요.";
  } else if (order.status === "pending") {
    if (!order.paymentKey && (!paymentKey || !Number.isSafeInteger(amount))) {
      error = "결제 정보가 올바르지 않아요.";
    } else {
      try {
        await confirmTossPayment(me, { orderId: order.id, paymentKey, amount });
      } catch (err) {
        error =
          err instanceof PaymentError
            ? err.message
            : "결제 확인이 늦어지고 있어요. 잠시 뒤 이 화면을 새로고침하거나 이용 내역에서 확인해 주세요.";
        if (!(err instanceof PaymentError)) console.error("[payment:confirm] 승인·지급 확인 필요", order.id);
      }
      order = (await getOrder(me.id, order.id)) ?? order;
    }
  }

  if (order.status === "pending" && isTossOrder(order.provider) && order.paymentKey) {
    return (
      <PaymentResult ok={false} title="승인 결과를 확인하고 있어요"
        description="추가 결제는 잠시 기다려 주세요. 결제 내역에서 이 주문의 결과를 다시 확인할 수 있어요."
        actions={[{ href: "/store?tab=history&view=orders", label: "결제 내역", primary: true }]} />
    );
  }

  if (order.refundedAmount > 0) {
    return <PaymentResult ok title={order.refundedAmount === order.amount ? "전액 환불된 주문이에요" : "일부 환불된 주문이에요"}
      description={order.orderName} actions={[{ href: "/store?tab=history&view=orders", label: "결제 내역", primary: true }]}>
      <ResultRows rows={[{ label: "원 결제", value: won(order.amount) }, { label: "환불", value: won(order.refundedAmount) },
        { label: "실결제", value: won(order.amount - order.refundedAmount) }]} />
    </PaymentResult>;
  }

  const test = TEST_ORDER_PROVIDERS.some(provider => provider === order.provider);
  const result = { orderId: order.id, method: payMethodOf(order.method) ?? "card", gateway: isTossOrder(order.provider) ? "toss" : "firstpay", test } as const;
  const backToRoom = await roomReturnAction(me, order);
  const backTab = order.kind === "pass" ? "/store?tab=pass" : "/store";
  if (order.status !== "paid") {
    return (
      <>
        {order.status !== "pending" && <ReportPayResult {...result} outcome="failed" />}
        <PaymentResult
          ok={false}
          title={order.status === "pending" ? "결제를 확인하지 못했어요" : "결제가 완료되지 않았어요"}
          description={error ?? (failReasonText(order.failReason) || "결제가 취소됐거나 실패했어요. 결제된 금액이 있다면 자동으로 취소돼요.")}
          actions={[
            backToRoom ?? { href: backTab, label: order.status === "pending" ? "상점으로" : "다시 결제하기", primary: true },
            { href: "/store?tab=history&view=orders", label: "결제 내역" },
          ]}
        >
          <ResultRows
            rows={[
              { label: "상품", value: order.orderName },
              { label: "금액", value: won(order.amount) },
            ]}
          />
        </PaymentResult>
      </>
    );
  }

  const [wallet, gift] = await Promise.all([getWalletSummary(me.id), orderGift(order)]);
  const base = CHARGE_PRODUCTS.find((p) => p.id === order.productId)?.amount ?? order.amount;
  // 광고 전환 '결제 완료'는 실제 결제(테스트·심사 결제 제외)이고 결제한 지 하루가 안 된 주문만 보낸다. 같은 주문은 브라우저가 한 번만 보낸다.
  const sincePaid = new Date().getTime() - (order.paidAt ?? order.updatedAt).getTime();
  const reportPurchase = !order.auto && REAL_WEB_PROVIDERS.some(p => p === order.provider) && sincePaid < 24 * 60 * 60 * 1000;
  return (
    <>
      <RefreshOnMount />
      <ReportPayResult {...result} outcome="paid" />
      {reportPurchase && <ReportPurchase orderId={order.id} amount={order.amount} />}
      <PaymentResult
        ok
        title={test ? "테스트 결제가 완료됐어요" : "결제가 완료됐어요"}
        description={test ? "실제 청구 없이 테스트 상품이 지급됐어요." : order.kind === "pass" ? "이용권이 바로 적용돼요." : `충전한 ${POINT_NAME}을 바로 쓸 수 있어요.`}
        actions={[
          backToRoom ?? { href: order.kind === "pass" ? "/store?tab=pass" : "/", label: order.kind === "pass" ? "이용권 확인" : "대화하러 가기", primary: true, back: order.kind !== "pass" },
          { href: "/store?tab=history&view=orders", label: "결제 내역" },
        ]}
      >
        {gift?.state === "applied" && (
          <GiftTicket theme={gift.theme} state="applied" title={giftTitle(gift)} status="적용 완료" className="w-full text-left">
            <GiftAmount base={base} total={base + gift.amount} extra={gift.amount} size="lg" />
            {gift.expiresAt && <p className="text-xs break-keep">추가로 받은 {gift.amount.toLocaleString()}{POINT_NAME}은 {formatDay(gift.expiresAt)}까지 쓸 수 있어요.</p>}
          </GiftTicket>
        )}
        {gift?.state === "held" && (
          <GiftTicket theme={gift.gift.theme} state="held" title={giftTitle(gift.gift)} className="w-full text-left">
            <p className="text-[13px] break-keep">이번 결제에는 쓰지 않았어요. {giftUntil(gift.gift) && `${giftUntil(gift.gift)} `}다른 충전에 쓸 수 있어요.</p>
          </GiftTicket>
        )}
        <ResultRows
          rows={[
            { label: "상품", value: order.orderName },
            { label: "결제 금액", value: won(order.amount) },
            { label: "결제 수단", value: order.method ?? "카드" },
            { label: "결제 일시", value: formatDateTime(order.paidAt ?? order.updatedAt) },
            { label: `보유 ${POINT_NAME}`, value: `${wallet.total.toLocaleString()}${POINT_NAME}` },
          ]}
        />
      </PaymentResult>
    </>
  );
}
