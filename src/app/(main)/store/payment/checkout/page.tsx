import { Suspense } from "react";
import type { Metadata } from "next";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { PageFrame } from "@/components/layout/page-header";
import { won } from "@/components/store/format";
import { PaymentResult, PaymentResultSkeleton, ResultRows } from "@/components/store/payment-result";
import { TossLauncher } from "@/components/store/toss-launcher";
import { isInAppBrowser } from "@/lib/in-app-browser";
import { PAY_METHOD_LABEL, payMethodOf } from "@/lib/pay-methods";
import { getOrder } from "@/lib/queries/wallet";
import { requireUser } from "@/lib/session";
import { tossCheckout } from "@/lib/toss-checkout";
import { isTossOrder } from "@/lib/toss-review";

// 결제사에는 주문번호가 든 주소 대신 출처만 보낸다. 출처까지 숨기면 간편결제사가 가맹점 확인을 못 할 수 있다.
export const metadata: Metadata = { title: "결제하기", robots: { index: false }, referrer: "strict-origin" };

export default function PaymentCheckoutPage(props: PageProps<"/store/payment/checkout">) {
  return (
    <PageFrame width="read">
      <Suspense fallback={<PaymentResultSkeleton />}>
        <CheckoutContent searchParams={props.searchParams} />
      </Suspense>
    </PageFrame>
  );
}

/** 결제창을 여는 화면에 머물 수 있는 시간. 지나면 가격·조건이 바뀌었을 수 있어 새로 주문하게 한다 */
const CHECKOUT_TTL_MS = 30 * 60_000;

/**
 * 토스페이먼츠 결제창을 여는 화면. 주문은 이미 저장돼 있고(startCheckout) 여기서는 결제창만 연다.
 * 대화방·상점 화면에 외부 결제 스크립트를 싣지 않으려고 따로 둔다. 결제가 끝나면 /api/payments/toss/return 이 승인한다.
 */
async function CheckoutContent({ searchParams }: { searchParams: PageProps<"/store/payment/checkout">["searchParams"] }) {
  const { orderId: raw } = await searchParams;
  const orderId = typeof raw === "string" && /^ord_[A-Za-z0-9_-]{6,60}$/.test(raw) ? raw : "";
  const me = await requireUser(orderId ? "/store/payment/checkout?orderId=" + orderId : "/store");
  const order = orderId ? await getOrder(me.id, orderId) : null;
  if (!order || !isTossOrder(order.provider)) {
    return <PaymentResult ok={false} title="주문을 찾을 수 없어요" description="결제한 계정과 주문을 확인해 주세요."
      actions={[{ href: "/store", label: "상점으로", primary: true }]} />;
  }
  // 뒤로 가기로 돌아왔을 때 이미 끝났거나 승인 중인 주문을 다시 결제하지 않게 한다.
  if (order.status === "failed") redirect("/store/payment/fail?orderId=" + encodeURIComponent(order.id));
  if (order.status !== "pending" || order.paymentKey) redirect("/store/payment/success?orderId=" + encodeURIComponent(order.id));

  const checkout = new Date().getTime() - order.createdAt.getTime() < CHECKOUT_TTL_MS ? tossCheckout(order, me.id) : null;
  if (!checkout) {
    return <PaymentResult ok={false} title="결제를 다시 시작해 주세요" description="결제 시간이 지났거나 지금은 이 결제수단을 이용할 수 없어요. 금액은 청구되지 않았어요."
      actions={[{ href: order.kind === "pass" ? "/store?tab=pass" : "/store", label: "상점으로", primary: true }]} />;
  }
  const method = payMethodOf(order.method) ?? "card";
  return (
    <TossLauncher
      checkout={checkout}
      method={method}
      label={PAY_METHOD_LABEL[method]}
      inApp={isInAppBrowser((await headers()).get("user-agent"))}
      test={order.provider === "toss_test"}
    >
      <ResultRows rows={[{ label: "상품", value: order.orderName }, { label: "결제 금액", value: won(order.amount) }]} />
    </TossLauncher>
  );
}
