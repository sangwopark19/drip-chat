"use client";

import { useCallback, useEffect, useRef, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Loader2 } from "lucide-react";
import { authErrorMessage } from "@/components/auth/auth-error";
import { withNext } from "@/components/auth/safe-next";
import { VerificationRequest } from "@/components/settings/account-security";
import { Button } from "@/components/ui/button";
import { receiveChristmasGift } from "@/lib/actions/rewards";
import { trackEvent } from "@/lib/analytics/track";
import { whenVisible } from "@/lib/analytics/visible";
import { POINT_NAME } from "@/lib/config";
import type { ChristmasGift } from "@/lib/coupon-gifts";
import { cn } from "@/lib/utils";
import { giftTitle, type CouponPreview } from "./charge-preview";
import { couponHref, GIFT_CODE, GIFT_EVENT, GIFT_EVENT_VERIFIED, type CouponVerification } from "./coupon-link";
import { GiftAmount, GiftTermList, GiftTicket } from "./gift-ticket";

const TITLE = giftTitle({ title: "", theme: "christmas" });

/**
 * 크리스마스 쿠폰 받기 카드. 페이지를 여는 요청(미리 불러오기, 크롤러 포함)은 쿠폰을 주지 않는다.
 * 회원이 실제로 화면을 보고 있을 때 서버 액션을 한 번 부르고, 받은 순간을 이 자리에서 알린다.
 */
export function GiftReceiver({ status, preview, place, auto, email, verification, chargeHref, signupBonus }: {
  status: ChristmasGift["status"];
  preview: CouponPreview | null;
  place: "event" | "store";
  auto: boolean;
  email?: string;
  verification?: CouponVerification;
  chargeHref: string;
  signupBonus: number;
}) {
  const router = useRouter();
  const [received, setReceived] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const started = useRef(false);

  const receive = useCallback(() => start(async () => {
    setError(null);
    const result = await receiveChristmasGift().catch(() => null);
    if (result?.status === "received") {
      trackEvent("coupon_redeemed", { place, auto });
      setReceived(true);
      return;
    }
    if (!result || result.status === "error") {
      trackEvent("coupon_receive_error", { place });
      setError(result?.error ?? "쿠폰을 받았는지 확인하지 못했어요. 아래 버튼으로 다시 받아 주세요.");
      return;
    }
    // 다른 탭에서 이미 받았거나 로그인·인증·기간이 달라졌다. 지금 상태로 다시 그린다.
    router.refresh();
  }), [router, place, auto]);

  useEffect(() => {
    if (!auto || status !== "ready" || started.current) return;
    return whenVisible(document.body, () => {
      if (started.current) return;
      started.current = true;
      receive();
    });
  }, [auto, status, receive]);

  // 메일을 다른 창에서 인증하고 돌아오면 바로 이어서 받는다.
  useEffect(() => {
    if (status !== "verify") return;
    const check = () => { if (document.visibilityState === "visible") router.refresh(); };
    document.addEventListener("visibilitychange", check);
    return () => document.removeEventListener("visibilitychange", check);
  }, [status, router]);

  if (status === "used") return (
    <GiftTicket theme="christmas" state="used" title={TITLE}>
      <p className="text-[13px] break-keep">이미 충전에 쓴 쿠폰이에요. 계정당 한 번만 쓸 수 있어요.</p>
    </GiftTicket>
  );

  const have = received || status === "held";
  const amount = preview && (
    <div className="flex flex-wrap items-baseline gap-x-2">
      <span className="text-xs opacity-75">{preview.price.toLocaleString("ko-KR")}원 충전이면</span>
      <GiftAmount base={preview.base} total={preview.total} extra={preview.present} />
    </div>
  );
  // 이벤트 페이지는 같은 화면 아래에, 결제할 때는 확인 창에 조건이 모두 나온다. 상점에서는 접어 둔다.
  const terms = preview && (place === "event" ? preview.until && <p className="text-xs opacity-80">{preview.until} 한 번</p> : (
    <details className="text-xs">
      <summary className="flex min-h-8 w-fit cursor-pointer items-center gap-1 opacity-80">{preview.until ? `${preview.until} 한 번 ·` : ""}<span className="underline underline-offset-4">조건 보기</span></summary>
      <GiftTermList terms={preview.terms} />
    </details>
  ));

  if (have) return (
    <div role="status">
      <GiftTicket key={received ? "received" : "held"} theme="christmas" state="held" title={received ? "크리스마스 쿠폰을 받았어요!" : TITLE}
        status={received ? "방금 받음" : undefined} pop={received} solid={received}>
        {amount}
        {terms}
        <Button asChild className={cn("mt-1 h-11 rounded-xl font-semibold", received ? "bg-[#ffe2a0] text-[#4a0d1a] hover:bg-[#ffe2a0]/90" : "bg-brand text-white")}>
          <Link href={chargeHref}>충전하고 2배 받기</Link>
        </Button>
      </GiftTicket>
    </div>
  );

  const waiting = status === "ready" && auto && !error;
  return (
    <GiftTicket theme="christmas" state="none" title={TITLE}
      status={status === "verify" ? "이메일 인증 필요" : waiting || pending ? "받는 중" : undefined}>
      <p role="status" className="text-[13px] font-medium break-keep empty:hidden">
        {(waiting || pending) && <span className="flex items-center gap-1.5"><Loader2 aria-hidden className="size-4 motion-safe:animate-spin" />쿠폰을 넣고 있어요…</span>}
      </p>
      {amount}
      {terms}
      {error && <p role="alert" className="text-[13px] font-medium text-destructive">{error}</p>}
      {status === "guest" && (
        <div className="mt-1 flex flex-col gap-1">
          <Button asChild className="bg-brand h-11 rounded-xl font-semibold text-white">
            <Link href={withNext("/signup", GIFT_EVENT)} data-track="ad_gift_coupon">가입하고 쿠폰{signupBonus > 0 && ` + ${signupBonus.toLocaleString("ko-KR")}${POINT_NAME}`} 받기</Link>
          </Button>
          <Link href={withNext("/login", GIFT_EVENT)} data-track="ad_gift_coupon"
            className="flex min-h-11 items-center justify-center text-[13px] text-muted-foreground underline underline-offset-4">
            로그인
          </Link>
        </div>
      )}
      {status === "verify" && email && (
        <div className="mt-1 flex flex-col gap-2">
          {verification && verification !== "done" && <p role="alert" className="text-sm font-medium">{authErrorMessage({ code: verification })}</p>}
          <VerificationRequest email={email} gift={place === "event" ? GIFT_EVENT_VERIFIED : couponHref(GIFT_CODE, "done")} />
        </div>
      )}
      {status === "ready" && !waiting && (
        <Button type="button" onClick={receive} disabled={pending} className="bg-brand mt-1 h-10 self-start rounded-lg px-4 font-semibold text-white">
          {pending && <Loader2 className="motion-safe:animate-spin" />}쿠폰 받기
        </Button>
      )}
    </GiftTicket>
  );
}
