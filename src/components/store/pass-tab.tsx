import { CalendarPlus, Clock, Infinity as InfinityIcon, Sparkles, Ticket, type LucideIcon } from "lucide-react";
import { CHECKIN_PLUS_BONUS, MEMORY_CHUNKS_BASE, POINT_NAME } from "@/lib/config";
import { PASS_KIND_INFO, PASS_PRODUCTS, type PassKind } from "@/lib/passes";
import { firstPayTestMode, paymentProviderFor } from "@/lib/payments";
import { getOwnedPasses, getPassHistory, type OwnedPass } from "@/lib/queries/wallet";
import { getCurrentUser } from "@/lib/session";
import { formatDateTime, formatDuration, won } from "./format";
import { GuestPurchaseLink } from "./guest-store";
import { PassHistoryList } from "./pass-history";
import { PaymentNotice } from "./payment-notice";
import { ProviderBanner } from "./provider-banner";
import { PurchaseButton } from "./purchase-dialog";
import { StoreSection } from "./section";

const KIND_ICON: Record<PassKind, LucideIcon> = { unlimited: InfinityIcon, checkin_plus: CalendarPlus, memory_plus: Sparkles };

const KIND_PERK: Record<PassKind, string> = {
  unlimited: "스탠다드 등급 모델의 값이 0이 돼요. (프리미엄 모델·긴 답변 등 선택 옵션은 차감)",
  checkin_plus: `출석 체크할 때마다 보너스 ${CHECKIN_PLUS_BONUS.toLocaleString()}${POINT_NAME}을 더 받아요.`,
  memory_plus: `세부기억을 켜면 ${MEMORY_CHUNKS_BASE}조각까지 값을 더 내지 않고 쓸 수 있어요.`,
};

/** userId가 없으면 비회원이다. 상품만 보이고 결제 버튼은 로그인으로 이어진다. */
export async function PassTab({ userId }: { userId: string | null }) {
  const [owned, history, viewer] = await Promise.all([userId ? getOwnedPasses(userId) : [], userId ? getPassHistory(userId, 20) : [], getCurrentUser()]);
  const provider = paymentProviderFor(viewer);
  const ownedByKind = new Map(owned.map((o) => [o.kind, o]));
  const kinds = Object.keys(PASS_KIND_INFO) as PassKind[];

  return (
    <div className="flex flex-col gap-5">
      <ProviderBanner provider={provider} test={firstPayTestMode()} />

      {userId && (
        <StoreSection title="보유 이용권">
          {owned.length === 0 ? (
            <p className="rounded-2xl bg-muted/50 p-5 text-center text-sm text-muted-foreground">지금 쓰고 있는 이용권이 없어요.</p>
          ) : (
            <ul className="flex flex-col gap-2">
              {owned.map((o) => (
                <OwnedPassRow key={o.kind} pass={o} />
              ))}
            </ul>
          )}
        </StoreSection>
      )}

      {/* 상품은 충전 탭과 같은 한 줄 카드: 왼쪽에 이용권 이름과 기간, 오른쪽에 결제 금액 버튼. */}
      {kinds.map((kind) => {
        const Icon = KIND_ICON[kind];
        const products = PASS_PRODUCTS.filter((p) => p.kind === kind && p.onSale);
        if (products.length === 0) return null;
        const mine = ownedByKind.get(kind);
        return (
          <section key={kind} aria-labelledby={`pass-${kind}`} className="flex flex-col gap-3">
            <div className="flex flex-col gap-1">
              <h2 id={`pass-${kind}`} className="flex items-center gap-1.5 text-lg font-bold tracking-tight lg:text-xl">
                <Icon aria-hidden className="size-4 text-primary" />
                {PASS_KIND_INFO[kind].label}
              </h2>
              <p className="text-[13px] leading-relaxed text-muted-foreground">{PASS_KIND_INFO[kind].description}</p>
            </div>
            <ul className="flex flex-col divide-y border-y">
              {products.map((p) => (
                <li
                  key={p.id}
                  className="flex items-center gap-3 py-4 tabular-nums"
                >
                  <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                    {p.highlight && (
                      <span className="bg-primary mb-1 self-start rounded px-1.5 py-0.5 text-xs font-bold leading-none text-primary-foreground">추천</span>
                    )}
                    <p className="text-lg font-bold tracking-tight lg:text-xl">{p.name}</p>
                    <p className="text-xs text-muted-foreground tabular-nums">
                      {p.days}일 · 하루 약 {won(Math.round(p.price / p.days))}
                    </p>
                  </div>
                  {!userId ? (
                    <GuestPurchaseLink tab="pass" emphasis={p.highlight || products.length === 1} className="min-w-[6.5rem] shrink-0">{won(p.price)}</GuestPurchaseLink>
                  ) : <PurchaseButton
                    provider={provider}
                    // 상품이 하나뿐이면 그 버튼이 이 칸의 할 일이라 강조한다.
                    emphasis={p.highlight || products.length === 1}
                    className="min-w-[6.5rem] shrink-0"
                    item={{
                      kind: "pass",
                      productId: p.id,
                      title: p.name,
                      price: p.price,
                      details: [
                        KIND_PERK[kind],
                        mine
                          ? `지금 이용권이 끝나는 ${formatDateTime(mine.endsAt)}부터 ${p.days}일 동안 이어서 쓸 수 있어요.`
                          : `결제하면 바로 시작돼 ${p.days}일 동안 쓸 수 있어요.`,
                        "이용을 시작한 이용권은 청약철회가 제한될 수 있어요.",
                      ],
                    }}
                  >
                    {won(p.price)}
                  </PurchaseButton>}
                </li>
              ))}
            </ul>
          </section>
        );
      })}

      <PaymentNotice />

      {userId && (
        <StoreSection title="이용권 이력" description="최근 20건">
          <PassHistoryList items={history} />
        </StoreSection>
      )}
    </div>
  );
}

function OwnedPassRow({ pass }: { pass: OwnedPass }) {
  const Icon = KIND_ICON[pass.kind];
  const next = pass.queued[0];
  return (
    <li className="flex items-start gap-3 rounded-2xl bg-primary/5 p-3.5">
      <span className="flex size-9 shrink-0 items-center justify-center rounded-full bg-primary/15 text-primary">
        <Icon className="size-4" />
      </span>
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <p className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-sm font-semibold">
          {pass.current?.productName ?? pass.label}
          {pass.current ? (
            <span className="flex items-center gap-1 text-xs font-medium text-primary">
              <Clock className="size-3" />
              {formatDuration(pass.current.remainingMs)} 남음
            </span>
          ) : (
            <span className="text-xs font-medium text-muted-foreground">시작 대기</span>
          )}
        </p>
        <p className="text-xs text-muted-foreground tabular-nums">
          {pass.current ? `${formatDateTime(pass.current.expiresAt)}까지` : next ? `${formatDateTime(next.startsAt)}부터 시작` : null}
        </p>
        {pass.current && next && (
          <p className="flex items-center gap-1 text-xs text-muted-foreground">
            <Ticket className="size-3" />
            다음 이용권 {next.productName} · {formatDateTime(next.startsAt)}부터 이어서 시작
            {pass.queued.length > 1 && ` 외 ${pass.queued.length - 1}개`}
          </p>
        )}
        {pass.queued.length > 0 && <p className="text-xs text-muted-foreground">모두 쓰면 {formatDateTime(pass.endsAt)}에 끝나요.</p>}
      </div>
    </li>
  );
}
