"use client";

import { useEffect, useRef, useTransition, type ReactNode } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Ticket } from "lucide-react";
import { toast } from "sonner";
import { GIFT_CODE } from "@/components/events/gift-offer";
import { Button } from "@/components/ui/button";
import { trackEvent } from "@/lib/analytics/track";
import { whenVisible } from "@/lib/analytics/visible";
import type { CouponPreview } from "./charge-preview";
import { couponHref } from "./coupon-link";
import { GiftAmount, GiftTermList, GiftTicket } from "./gift-ticket";

type Surface = "room" | "store";
type RegisterAction = () => Promise<{ ok: true } | { ok: false; error: string }>;

/** 쿠폰 받기와 결제 동의를 분리한다. 기록에는 코드·이메일·실패 원문을 담지 않는다. */
export async function registerOffer(
  surface: Surface, test: boolean, action: RegisterAction,
) {
  const meta = { state: "eligible", test };
  trackEvent(`${surface}_coupon_attempt`, meta);
  const result = await action().catch(() => null);
  if (result?.ok) {
    trackEvent(`${surface}_coupon_registered`, meta);
    toast.success("쿠폰을 받았어요. 결제할 때 이번에 쓸지 고를 수 있어요.");
  } else {
    trackEvent(`${surface}_coupon_error`, meta);
    toast.error(result?.error ?? "쿠폰을 받았는지 확인하지 못했어요. 화면을 새로고침해 주세요.");
  }
  return !!result?.ok;
}

export function ChargeOffer({ preview, surface, test, disabled, onRegister, inDialog, newTab = surface === "room" }: {
  preview: CouponPreview;
  surface: Surface;
  test: boolean;
  disabled: boolean;
  onRegister: () => void;
  inDialog?: boolean;
  newTab?: boolean;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const { state } = preview;
  useEffect(() => {
    if (!inDialog) return whenVisible(ref.current, () => trackEvent(`${surface}_coupon_visible`, { state, test }));
  }, [surface, test, state, inDialog]);

  const held = state === "registered";
  return (
    <div ref={ref}>
      <GiftTicket
        theme={preview.theme} state={held ? "held" : "none"} title={preview.title}
        status={preview.theme === "first" ? "자동 적용" : undefined}
        action={state === "eligible" ? (
          <Button type="button" disabled={disabled} onClick={onRegister}
            size="lg" className="mt-0.5 self-start">쿠폰 받기</Button>
        ) : state === "verify" || state === "guest" ? (
          <Link href={couponHref(GIFT_CODE)} target={newTab ? "_blank" : undefined} rel="noreferrer"
            onClick={() => trackEvent(`${surface}_coupon_verify`, { state, test })}
            className="inline-flex min-h-11 items-center self-start text-sub font-semibold text-primary underline underline-offset-4">
            {state === "guest" ? "가입하고 쿠폰 받기" : "이메일 인증하고 받기"}{newTab && " (새 탭)"}
          </Link>
        ) : null}
      >
        <p role="status" className="text-sub font-medium break-keep">
          {preview.theme === "first" ? "처음 충전하면 자동으로 2배가 돼요."
            : held ? "결제할 때 이번에 쓸지 아껴둘지 고를 수 있어요." : "받아 두면 원하는 결제에 한 번 쓸 수 있어요."}
        </p>
        {/* 받아 둔 뒤에는 상품마다 쿠폰을 쓴 양이 나오므로 예시를 되풀이하지 않는다. */}
        {!held && (
          <div className="flex flex-wrap items-baseline gap-x-2">
            <span className="text-xs text-muted-foreground">{preview.price.toLocaleString("ko-KR")}원 충전이면</span>
            <GiftAmount base={preview.base} total={preview.total} extra={preview.present} count={preview.count} />
          </div>
        )}
        <GiftTermList terms={preview.terms} className="text-muted-foreground" />
        {test && <p className="text-xs font-medium break-keep">실제 청구가 없는 테스트 결제에서도 이 혜택은 한 번만 쓸 수 있어요.</p>}
      </GiftTicket>
    </div>
  );
}

/** 대화방 충전 카드의 쿠폰 한 줄. 받는 양과 조건은 결제 확인 창에서 보여 주고, 여기서는 이어가기 버튼보다 앞세우지 않는다. */
export function CouponLine({ preview, test, disabled, onRegister, gain }: {
  preview: CouponPreview; test: boolean; disabled: boolean; onRegister: () => void;
  /** 받아 둔 혜택을 위 버튼의 금액에 쓰면 얼마가 되는지 */
  gain?: string;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const { state } = preview;
  useEffect(() => whenVisible(ref.current, () => trackEvent("room_coupon_visible", { state, test })), [state, test]);
  const until = preview.until && <span className="font-normal text-muted-foreground">{preview.until}</span>;
  const line = "h-11 w-full gap-2 text-sub";
  return (
    <div ref={ref}>
      {state === "eligible" ? (
        <Button type="button" variant="outline" className={line} disabled={disabled} onClick={onRegister}>
          <Ticket aria-hidden />2배 쿠폰 받기{until}
        </Button>
      ) : state === "verify" ? (
        <Button asChild variant="outline" className={line}>
          <Link href={couponHref(GIFT_CODE)} target="_blank" rel="noreferrer" onClick={() => trackEvent("room_coupon_verify", { state, test })}>
            <Ticket aria-hidden />이메일 인증하고 2배 쿠폰 받기<span className="sr-only"> (새 탭)</span>
          </Link>
        </Button>
      ) : (
        <p role="status" className="flex min-h-8 flex-wrap items-center justify-center gap-x-1.5 text-sub font-semibold tabular-nums">
          <Ticket aria-hidden className="size-4 text-primary" />{preview.theme === "first" ? "첫 충전 2배 자동 적용" : "2배 쿠폰 있음"}
          {gain && <span className="font-normal">{gain}</span>}{preview.theme !== "first" && until}
        </p>
      )}
    </div>
  );
}

/** 상점에서 아직 받지 않은 쿠폰을 받는다. 상품 목록 위와 결제 확인 창이 함께 쓴다. */
export function StoreCouponOffer({ preview, test, registerAction, inDialog }: {
  preview: CouponPreview;
  test: boolean;
  registerAction: RegisterAction;
  inDialog?: boolean;
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  return (
    <ChargeOffer preview={preview} surface="store" test={test} inDialog={inDialog} disabled={pending}
      onRegister={() => start(async () => {
        // 받기에 성공하면 redeemCoupon의 refresh()가 같은 응답에서 상품 정보를 다시 그린다.
        if (!(await registerOffer("store", test, registerAction))) router.refresh();
      })} />
  );
}

/** 쿠폰 기간이 끝나거나 다른 탭에서 계정·쿠폰이 바뀌면 상품을 새 조건으로 다시 그린다. */
export function StoreChargeOffer({ preview, test, children, registerAction }: {
  preview: CouponPreview | null;
  registerAction: RegisterAction;
  test: boolean;
  children: ReactNode;
}) {
  const router = useRouter();
  const expires = preview?.expires;
  useEffect(() => {
    // 만료가 24.8일보다 멀면 브라우저 타이머의 상한에 맞춰 남은 시간을 다시 잰다.
    let timer: ReturnType<typeof setTimeout> | undefined;
    const checkExpiry = () => {
      if (!expires) return;
      const left = expires - Date.now();
      if (left <= 0) router.refresh();
      else timer = setTimeout(checkExpiry, Math.min(2_147_483_647, left + 100));
    };
    checkExpiry();
    const refresh = () => { if (document.visibilityState === "visible") router.refresh(); };
    window.addEventListener("focus", refresh);
    return () => { clearTimeout(timer); window.removeEventListener("focus", refresh); };
  }, [expires, router]);

  return (
    <div className="flex min-w-0 flex-col gap-2">
      {preview && <StoreCouponOffer preview={preview} test={test} registerAction={registerAction} />}
      {children}
    </div>
  );
}
