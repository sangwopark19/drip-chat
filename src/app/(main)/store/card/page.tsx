import { Suspense } from "react";
import type { Metadata } from "next";
import { PageFrame } from "@/components/layout/page-header";
import { formatDateTime, won } from "@/components/store/format";
import { PaymentResult, PaymentResultSkeleton, ResultRows } from "@/components/store/payment-result";
import { CHARGE_PRODUCTS, POINT_NAME } from "@/lib/config";
import { getAutoRecharge, getBillingCardSummary } from "@/lib/queries/wallet";
import { requireUser } from "@/lib/session";

export const metadata: Metadata = { title: "카드 등록 결과", robots: { index: false } };

export default function CardResultPage(props: PageProps<"/store/card">) {
  return (
    <PageFrame width="read">
      <Suspense fallback={<PaymentResultSkeleton />}>
        <CardResult searchParams={props.searchParams} />
      </Suspense>
    </PageFrame>
  );
}

function pick(value: string | string[] | undefined) {
  return typeof value === "string" ? value : "";
}

/** 자주 나오는 카드 등록 창 결과 코드는 우리 문구로 안내한다. 나머지는 결제사·서버 메시지를 보여 준다 */
const KNOWN_CODES: Record<string, { title: string; description: string }> = {
  // 퍼스트페이: 고객이 카드 등록 창을 닫음
  "9000": { title: "카드 등록을 취소했어요", description: "카드를 등록하지 않았어요. 자동 충전을 쓰려면 다시 등록해 주세요." },
};

const SETTINGS = "/store#auto-recharge";

/**
 * 카드 등록 결과 화면. 퍼스트페이 카드 등록 창의 returnUrl(/api/payments/firstpay/billing/return)이 등록을 끝낸 뒤
 * status(ok|fail)와 실패 코드만 붙여 이리로 보낸다. 성공이면 지금 쓰는 카드를 DB에서 다시 읽어 보여 준다.
 */
async function CardResult({ searchParams }: { searchParams: PageProps<"/store/card">["searchParams"] }) {
  const sp = await searchParams;
  const me = await requireUser("/store");
  const card = pick(sp.status) === "ok" ? await getBillingCardSummary(me.id) : null;

  if (!card) {
    const code = pick(sp.code).slice(0, 64);
    const known = KNOWN_CODES[code];
    return (
      <PaymentResult
        ok={false}
        title={known?.title ?? "카드를 등록하지 못했어요"}
        description={known?.description ?? (pick(sp.message).slice(0, 200) || "카드 등록을 마치지 못했어요. 잠시 후 다시 시도해 주세요.")}
        actions={[
          { href: SETTINGS, label: "다시 등록하기", primary: true },
          { href: "/store", label: "상점으로" },
        ]}
      >
        {code && !known && <ResultRows rows={[{ label: "오류 코드", value: code }]} />}
      </PaymentResult>
    );
  }

  const setting = await getAutoRecharge(me.id);
  const product = CHARGE_PRODUCTS.find((p) => p.id === setting?.productId);
  return (
    <PaymentResult
      ok
      title="카드를 등록했어요"
      description="자동 충전을 켜 두면 잔액이 기준보다 적어질 때 이 카드로 결제돼요. 상점의 자동 충전에서 언제든 끄거나 카드를 삭제할 수 있어요."
      actions={[
        { href: SETTINGS, label: setting?.enabled ? "자동 충전 설정 보기" : "자동 충전 켜기", primary: true },
        { href: "/", label: "대화하러 가기" },
      ]}
    >
      <ResultRows
        rows={[
          { label: "카드", value: `${card.issuer}${card.checkCard ? " (체크)" : ""}` },
          { label: "카드번호", value: card.cardNo || "-" },
          { label: "등록 일시", value: formatDateTime(card.registeredAt) },
          {
            label: "자동 충전",
            value:
              setting?.enabled && product
                ? `잔액 ${setting.threshold.toLocaleString()}${POINT_NAME} 미만 → ${won(product.price)}`
                : "꺼짐",
          },
        ]}
      />
    </PaymentResult>
  );
}
