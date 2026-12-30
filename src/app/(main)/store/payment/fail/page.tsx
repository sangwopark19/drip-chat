import { Suspense } from "react";
import type { Metadata } from "next";
import { PageFrame } from "@/components/layout/page-header";
import { won } from "@/components/store/format";
import { PaymentResult, PaymentResultSkeleton, ResultRows } from "@/components/store/payment-result";
import { ReportPayResult } from "@/components/store/report-pay-result";
import { roomReturnAction } from "@/lib/chat/room-wallet";
import { redirect } from "next/navigation";
import { abandonTossOrder } from "@/lib/toss-approval";
import { isKnownFailCode, payFailNotice } from "@/lib/pay-fail";
import { payMethodOf } from "@/lib/pay-methods";
import { getOrder } from "@/lib/queries/wallet";
import { TEST_ORDER_PROVIDERS } from "@/lib/payment-types";
import { requireUser } from "@/lib/session";
import { isTossOrder } from "@/lib/toss-review";

export const metadata: Metadata = { title: "결제 실패", robots: { index: false }, referrer: "no-referrer" };

export default function PaymentFailPage(props: PageProps<"/store/payment/fail">) {
  return (
    <PageFrame width="read">
      <Suspense fallback={<PaymentResultSkeleton />}>
        <FailContent searchParams={props.searchParams} />
      </Suspense>
    </PageFrame>
  );
}

function pick(value: string | string[] | undefined) {
  return typeof value === "string" ? value : "";
}

/** 토스페이먼츠 failUrl, 퍼스트페이 returnUrl 처리 결과: code·message·orderId(취소 시 없을 수 있음) */
async function FailContent({ searchParams }: { searchParams: PageProps<"/store/payment/fail">["searchParams"] }) {
  const sp = await searchParams;
  const code = pick(sp.code).slice(0, 64);
  const message = pick(sp.message).slice(0, 200);
  const orderId = pick(sp.orderId).slice(0, 80);
  const me = await requireUser(/^ord_[A-Za-z0-9_-]{6,60}$/.test(orderId)
    ? `/store/payment/fail?${new URLSearchParams({ orderId, ...(isKnownFailCode(code) ? { code } : {}) })}` : "/store");

  let order = orderId ? await getOrder(me.id, orderId) : null;
  // 퍼스트페이 주문은 returnUrl에서 이미 정리했고, 대기 중이면 승인이 진행 중일 수 있어 여기서 바꾸지 않는다.
  if (order && isTossOrder(order.provider)) {
    if (order.status === "pending" && !order.paymentKey) {
      await abandonTossOrder(me, order.id, [code, message].filter(Boolean).join(": ") || "결제 실패");
      order = await getOrder(me.id, order.id);
    }
  }

  if (orderId && !order) {
    return <PaymentResult ok={false} title="주문을 찾을 수 없어요" description="결제한 계정과 주문을 확인해 주세요."
      actions={[{ href: "/store?tab=history&view=orders", label: "결제 내역", primary: true }]} />;
  }
  if (order && (order.status === "paid" || order.status === "pending" || (isTossOrder(order.provider) && order.paymentKey))) redirect("/store/payment/success?orderId=" + encodeURIComponent(order.id));
  const notice = payFailNotice(code, order?.failReason);
  const backToRoom = await roomReturnAction(me, order);
  const backTab = order?.kind === "pass" ? "/store?tab=pass" : "/store";
  return (
    <>
      {order && <ReportPayResult orderId={order.id} method={payMethodOf(order.method) ?? "card"} gateway={isTossOrder(order.provider) ? "toss" : "firstpay"}
        outcome={notice.canceled ? "canceled" : "failed"} test={TEST_ORDER_PROVIDERS.some(p => p === order.provider)} />}
      <PaymentResult
        ok={false}
        title={notice.title}
        description={notice.description}
        actions={[
          backToRoom ?? { href: backTab, label: "다시 결제하기", primary: true },
          { href: "/store?tab=history&view=orders", label: "결제 내역" },
        ]}
      >
        {order && (
          <ResultRows
            rows={[
              { label: "상품", value: order.orderName },
              { label: "금액", value: won(order.amount) },
              ...(code ? [{ label: "오류 코드", value: code }] : []),
            ]}
          />
        )}
      </PaymentResult>
    </>
  );
}
