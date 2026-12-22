"use client";

import { useEffect, useRef, useTransition, type ReactNode } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { GIFT_CODE } from "@/components/events/gift-offer";
import { Button } from "@/components/ui/button";
import { trackEvent } from "@/lib/analytics/track";
import { whenVisible } from "@/lib/analytics/visible";
import type { CouponPreview } from "./charge-preview";
import { couponHref } from "./coupon-link";

type Surface = "room" | "store";
type RegisterAction = () => Promise<{ ok: true } | { ok: false; error: string }>;

/** 등록 동작과 결제 동의를 분리한다. 기록에는 코드·이메일·실패 원문을 담지 않는다. */
export async function registerOffer(
  surface: Surface, test: boolean, action: RegisterAction,
) {
  const meta = { state: "eligible", test };
  trackEvent(`${surface}_coupon_attempt`, meta);
  const result = await action().catch(() => null);
  if (result?.ok) {
    trackEvent(`${surface}_coupon_registered`, meta);
    toast.success("쿠폰을 등록했어요. 적용된 금액을 확인해 주세요.");
  } else {
    trackEvent(`${surface}_coupon_error`, meta);
    toast.error(result?.error ?? "쿠폰 등록 결과를 확인하지 못했어요. 등록 내역을 확인해 주세요.");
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

  return (
    <div className="rounded-xl bg-primary/[0.07] px-3 py-2 text-[13px] leading-relaxed">
      <div ref={ref} className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1">
        <p role="status" className="break-keep font-semibold text-primary">{preview.headline}</p>
        {state === "eligible" && (
          <Button type="button" variant="outline" disabled={disabled} onClick={onRegister}
            className="min-h-10 rounded-lg text-[13px] font-semibold">쿠폰 등록하기</Button>
        )}
        {state === "verify" && (
          <Link href={couponHref(GIFT_CODE)} target={newTab ? "_blank" : undefined} rel="noreferrer"
            onClick={() => trackEvent(`${surface}_coupon_verify`, { state, test })}
            className="inline-flex min-h-10 items-center font-medium underline underline-offset-4">
            이메일 인증 후 등록{newTab && " (새 탭)"}
          </Link>
        )}
      </div>
      {test && <p className="break-keep text-xs font-medium">실제 청구가 없는 테스트 결제도 등록한 쿠폰이 사용돼요.</p>}
      <details className="break-keep text-xs text-muted-foreground">
        <summary className="cursor-pointer py-1.5">
          {preview.until && <>{preview.until}까지 · </>}쿠폰 조건
        </summary>
        <p>{preview.detail}</p>
        <p>{preview.until && "한국 시간 기준 · "}{preview.terms}</p>
      </details>
    </div>
  );
}

/** 상품을 새 조건으로 다시 그리는 동안 이전 금액으로 결제를 시작할 수 없게 한다. */
export function StoreChargeOffer({ preview, test, children, registerAction }: {
  preview: CouponPreview | null;
  registerAction: RegisterAction;
  test: boolean;
  children: ReactNode;
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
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
    // 다른 탭에서 계정을 바꾸거나 선물을 등록·사용했을 수 있다.
    const refresh = () => { if (document.visibilityState === "visible") router.refresh(); };
    window.addEventListener("focus", refresh);
    return () => { clearTimeout(timer); window.removeEventListener("focus", refresh); };
  }, [expires, router]);

  return (
    <fieldset disabled={pending} className="flex min-w-0 flex-col gap-2">
      {preview && <ChargeOffer preview={preview} surface="store" test={test} disabled={pending}
        onRegister={() => start(async () => {
          // 등록 성공은 redeemCoupon의 refresh()가 같은 응답에서 상품 정보를 다시 그린다.
          if (!(await registerOffer("store", test, registerAction))) router.refresh();
        })} />}
      {children}
    </fieldset>
  );
}
