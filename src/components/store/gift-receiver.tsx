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
export function GiftReceiver({ status, preview, model, place, auto, email, verification, chargeHref, signupBonus }: {
  status: ChristmasGift["status"];
  preview: CouponPreview | null;
  /** 대화 횟수를 계산한 모델 */
  model?: string;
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
      <GiftAmount base={preview.base} total={preview.total} extra={preview.present} count={preview.count} />
    </div>
  );
  const terms = (className: string) => preview && (
    <div className={className}>
      <GiftTermList terms={preview.terms} />
      {model && preview.count && <p className="text-xs break-keep">대화 횟수는 {model} 기본 요금으로 계산했어요.</p>}
    </div>
  );

  if (have) return (
    <div role="status">
      <GiftTicket key={received ? "received" : "held"} theme="christmas" state="held" title={received ? "크리스마스 쿠폰을 받았어요!" : TITLE}
        status={received ? "방금 받음" : undefined} pop={received} solid={received}>
        <p className="text-[13px] font-medium break-keep">원하는 충전에 한 번 쓸 수 있어요. 결제할 때 이번에 쓸지 아껴둘지 고르면 돼요.</p>
        {amount}
        {terms(received ? "opacity-90" : "text-muted-foreground")}
        <div className="mt-1 flex flex-wrap gap-2">
          <Button asChild size="sm" className={cn("h-10 flex-1 rounded-lg px-2 text-[13px] font-semibold", received ? "bg-[#ffe2a0] text-[#4a0d1a] hover:bg-[#ffe2a0]/90" : "bg-brand text-white")}>
            <Link href={chargeHref}>충전하러 가기</Link>
          </Button>
          <Button asChild variant="outline" size="sm" className={cn("h-10 flex-1 rounded-lg px-2 text-[13px]", received && "border-white/50 bg-transparent text-white hover:bg-white/10 hover:text-white")}>
            <Link href="/">캐릭터 둘러보기</Link>
          </Button>
        </div>
      </GiftTicket>
    </div>
  );

  const waiting = status === "ready" && auto && !error;
  return (
    <GiftTicket theme="christmas" state="none" title={TITLE}
      status={status === "guest" ? "가입하면 받아요" : status === "verify" ? "이메일 인증 필요" : waiting || pending ? "받는 중" : undefined}>
      <p role="status" className="text-[13px] font-medium break-keep">
        {status === "guest" ? "가입하고 돌아오면 쿠폰이 바로 들어와요. 이메일로 가입하면 메일 인증 뒤에 들어와요."
          : status === "verify" ? "이메일 인증만 마치면 쿠폰이 바로 들어와요."
            : waiting || pending ? <span className="flex items-center gap-1.5"><Loader2 aria-hidden className="size-4 motion-safe:animate-spin" />쿠폰을 넣고 있어요…</span>
              : "받아 두면 원하는 충전에 한 번 쓸 수 있어요."}
      </p>
      {amount}
      {terms("text-muted-foreground")}
      {error && <p role="alert" className="text-[13px] font-medium text-destructive">{error}</p>}
      {status === "guest" && (
        <div className="mt-1 flex flex-col gap-1">
          {signupBonus > 0 && <p className="text-[13px] font-semibold text-primary">신규 가입하면 {signupBonus.toLocaleString("ko-KR")}{POINT_NAME}도 바로 드려요</p>}
          <Button asChild className="bg-brand h-11 rounded-xl font-semibold text-white">
            <Link href={withNext("/signup", GIFT_EVENT)} data-track="ad_gift_coupon">가입하고 쿠폰 받기</Link>
          </Button>
          <Link href={withNext("/login", GIFT_EVENT)} data-track="ad_gift_coupon"
            className="flex min-h-11 items-center justify-center text-[13px] font-medium underline underline-offset-4">
            이미 가입했다면 로그인하고 받기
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
