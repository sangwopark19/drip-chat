import { Suspense } from "react";
import type { Metadata } from "next";
import { won } from "@/components/store/format";
import { PaymentResult, PaymentResultSkeleton, ResultRows } from "@/components/store/payment-result";
import { ReportPayResult } from "@/components/store/report-pay-result";
import { roomReturnAction } from "@/lib/chat/room-wallet";
import { redirect } from "next/navigation";
import { abandonTossOrder } from "@/lib/toss-approval";
import { payMethodOf } from "@/lib/pay-methods";
import { getOrder } from "@/lib/queries/wallet";
import { TEST_ORDER_PROVIDERS } from "@/lib/payment-types";
import { requireUser } from "@/lib/session";
import { isTossOrder } from "@/lib/toss-review";

export const metadata: Metadata = { title: "결제 실패", robots: { index: false }, referrer: "no-referrer" };

export default function PaymentFailPage(props: PageProps<"/store/payment/fail">) {
  return (
    <div className="mx-auto flex w-full max-w-md flex-col px-4 py-8 sm:py-12">
      <Suspense fallback={<PaymentResultSkeleton />}>
        <FailContent searchParams={props.searchParams} />
      </Suspense>
    </div>
  );
}

const CANCELED = { title: "결제를 취소했어요", description: "결제창을 닫아 결제가 진행되지 않았어요. 금액은 청구되지 않아요." };

const UNAVAILABLE = { title: "지금은 이 결제수단을 쓸 수 없어요", description: "금액은 청구되지 않았어요. 다른 결제수단으로 다시 결제해 주세요." };

/** 자주 나오는 결제창 오류 코드는 우리 문구로 안내한다. 나머지는 결제사 메시지를 보여 준다. */
const KNOWN_CODES: Record<string, { title: string; description: string }> = {
  PAY_PROCESS_CANCELED: CANCELED,
  USER_CANCEL: CANCELED,
  // 퍼스트페이: 고객 취소 / 카드사 인증 취소 / 결제창 30분 초과
  "9000": CANCELED,
  "9121": { title: "카드 인증을 취소했어요", description: "카드사 인증을 마치지 않아 결제가 진행되지 않았어요. 금액은 청구되지 않아요." },
  "9013": { title: "결제 시간이 지났어요", description: "결제창을 연 뒤 30분이 지나 결제가 취소됐어요. 다시 결제해 주세요." },
  // 퍼스트페이: 점검 중이거나 계약되지 않은 간편결제
  "9016": UNAVAILABLE,
  "9017": UNAVAILABLE,
  "9103": UNAVAILABLE,
  "9200": UNAVAILABLE,
  "9214": UNAVAILABLE,
  // 토스페이먼츠: 결제창이 이유를 알려 주지 않고 열리지 않은 경우
  UNKNOWN: { title: "결제창을 열지 못했어요", description: "금액은 청구되지 않았어요. 잠시 후 다시 시도하거나 다른 결제수단으로 결제해 주세요." },
  PAY_PROCESS_ABORTED: { title: "결제가 중단됐어요", description: "결제 진행 중 문제가 생겼어요. 잠시 후 다시 시도해 주세요." },
  REJECT_CARD_COMPANY: {
    title: "카드사에서 결제를 거절했어요",
    description: "카드 정보, 한도, 해외 결제 차단 설정 등을 확인하거나 다른 카드로 결제해 주세요.",
  },
};

/** 주문에 남긴 "코드: 안내" 앞의 코드. 코드는 아래 줄에 따로 보여 준다 */
const CODE_PREFIX = /^[A-Z0-9_]+: /;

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
    ? `/store/payment/fail?${new URLSearchParams({ orderId, ...(Object.hasOwn(KNOWN_CODES, code) ? { code } : {}) })}` : "/store");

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
  const known = Object.hasOwn(KNOWN_CODES, code) ? KNOWN_CODES[code] : undefined;
  const backToRoom = await roomReturnAction(me, order);
  const backTab = order?.kind === "pass" ? "/store?tab=pass" : "/store";
  return (
    <>
      {order && <ReportPayResult orderId={order.id} method={payMethodOf(order.method) ?? "card"} gateway={isTossOrder(order.provider) ? "toss" : "firstpay"}
        outcome={known === CANCELED || code === "9121" ? "canceled" : "failed"} test={TEST_ORDER_PROVIDERS.some(p => p === order.provider)} />}
      <PaymentResult
        ok={false}
        title={known?.title ?? "결제하지 못했어요"}
        description={known?.description ?? (order?.failReason?.replace(CODE_PREFIX, "") || "결제를 완료하지 못했어요. 결제 내역을 확인해 주세요.")}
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
