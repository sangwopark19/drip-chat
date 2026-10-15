import { Suspense } from "react";
import type { Metadata } from "next";
import { won } from "@/components/store/format";
import { PaymentResult, PaymentResultSkeleton, ResultRows } from "@/components/store/payment-result";
import { failOrder } from "@/lib/payments";
import { getOrder } from "@/lib/queries/wallet";
import { requireUser } from "@/lib/session";

export const metadata: Metadata = { title: "결제 실패", robots: { index: false } };

export default function PaymentFailPage(props: PageProps<"/store/payment/fail">) {
  return (
    <div className="mx-auto flex w-full max-w-md flex-col px-4 py-8 sm:py-12">
      <Suspense fallback={<PaymentResultSkeleton />}>
        <FailContent searchParams={props.searchParams} />
      </Suspense>
    </div>
  );
}

/** 자주 나오는 결제창 오류 코드는 우리 문구로 안내한다. 나머지는 결제사 메시지를 보여 준다. */
const KNOWN_CODES: Record<string, { title: string; description: string }> = {
  PAY_PROCESS_CANCELED: { title: "결제를 취소했어요", description: "결제창을 닫아 결제가 진행되지 않았어요. 금액은 청구되지 않아요." },
  USER_CANCEL: { title: "결제를 취소했어요", description: "결제창을 닫아 결제가 진행되지 않았어요. 금액은 청구되지 않아요." },
  PAY_PROCESS_ABORTED: { title: "결제가 중단됐어요", description: "결제 진행 중 문제가 생겼어요. 잠시 후 다시 시도해 주세요." },
  REJECT_CARD_COMPANY: {
    title: "카드사에서 결제를 거절했어요",
    description: "카드 정보, 한도, 해외 결제 차단 설정 등을 확인하거나 다른 카드로 결제해 주세요.",
  },
};

function pick(value: string | string[] | undefined) {
  return typeof value === "string" ? value : "";
}

/** 토스페이먼츠 failUrl: code·message·orderId(취소 시 없을 수 있음) */
async function FailContent({ searchParams }: { searchParams: PageProps<"/store/payment/fail">["searchParams"] }) {
  const sp = await searchParams;
  const code = pick(sp.code).slice(0, 64);
  const message = pick(sp.message).slice(0, 200);
  const orderId = pick(sp.orderId).slice(0, 80);
  const me = await requireUser("/store");

  const order = orderId ? await getOrder(me.id, orderId) : null;
  if (order?.status === "pending") await failOrder(order.id, me.id, [code, message].filter(Boolean).join(": ") || "결제 실패");

  const known = KNOWN_CODES[code];
  const backTab = order?.kind === "pass" ? "/store?tab=pass" : "/store";
  return (
    <PaymentResult
      ok={false}
      title={known?.title ?? "결제하지 못했어요"}
      description={known?.description ?? (message || "결제를 완료하지 못했어요. 잠시 후 다시 시도해 주세요.")}
      actions={[
        { href: backTab, label: "다시 결제하기", primary: true },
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
  );
}
