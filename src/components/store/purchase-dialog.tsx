"use client";

import { useEffect, useRef, useState, useTransition, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { CreditCard, FlaskConical, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { PhoneVerificationButton } from "@/components/settings/phone-verification-button";
import { abandonTossCheckout, purchaseMock, startCheckout, startTossCheckout } from "@/lib/actions/store";
import { trackEvent } from "@/lib/analytics/track";
import type { CheckoutRequest } from "@/lib/chat/room-wallet";
import { PAY_METHOD_LABEL } from "@/lib/pay-methods";
import type { PaymentProvider } from "@/lib/payments";
import { cn } from "@/lib/utils";
import { AdultCheck, AdultChecked } from "./adult-check";
import type { GiftChoice } from "./charge-preview";
import { won } from "./format";
import { GiftPicker } from "./gift-picker";
import { openCheckout, PayMethodPicker, usePayMethod } from "./pay-method-picker";
import { openTossPayment, TOSS_CANCEL_CODES, tossError } from "./toss";

type RoomPurchase = {
  request: Omit<CheckoutRequest, "agreed" | "attempt">;
  notice: ReactNode;
  test: boolean;
  updating: boolean;
  onLeave: (slot: string) => Promise<boolean>;
  refresh: () => void;
};

export type PurchaseItem = {
  kind: "charge" | "pass";
  productId: string;
  /** 다이얼로그 제목에 쓰는 상품 이름 */
  title: string;
  price: number;
  /** 상품 안내 (보너스, 이용 기간, 시작일 등) */
  details?: string[];
};

/** 결제창으로 이동하는 동안 버튼을 돌게 두는 시간. 이동이 막히면 이 뒤에 다시 누를 수 있다 */
export const REDIRECT_WAIT_MS = 15_000;

/** 휴대폰·태블릿이면 퍼스트페이 모바일 결제창(카드 등록 창)을 쓴다 */
export function prefersMobileCheckout() {
  return window.matchMedia("(max-width: 767px), (pointer: coarse)").matches;
}

const DESCRIPTION: Record<PaymentProvider, string> = {
  firstpay: "신용·체크카드로 결제해요.",
  toss: "토스페이먼츠 테스트 결제창이 열려요. 실제 청구되지 않아요.",
  mock: "테스트 환경이에요. 실제 결제 없이 바로 지급돼요.",
  none: "지금은 결제할 수 없어요.",
};

/**
 * 구매 버튼 + 확인 다이얼로그.
 * - firstpay: 고른 결제수단으로 서버에서 주문과 결제 주소를 만든 뒤 그 주소로 이동한다 (승인은 결제사 복귀 주소에서 서버가 처리)
 *   관리자가 간편결제를 열지 않았으면 고를 것 없이 퍼스트페이 신용카드로 진행한다.
 * - toss: 심사 계정의 테스트 결제. 서버에서 주문을 만든 뒤 토스페이먼츠 결제창을 연다 (승인은 successUrl에서 서버가 처리)
 *   토스로 받는 결제는 심사 계정과 일반 회원 모두 성인 인증(휴대폰 본인확인)을 먼저 해야 한다. 인증 전이면 동의와 결제 버튼 대신 인증 버튼이 나온다.
 * - mock: 결제 없이 바로 지급한다 (테스트 환경)
 * - none: 버튼을 비활성화한다
 */
export function PurchaseButton({
  provider,
  item,
  children,
  className,
  emphasis = false,
  storeTest,
  storeRevision,
  room,
  gift,
  notice,
}: {
  provider: PaymentProvider;
  item: PurchaseItem;
  room?: RoomPurchase;
  /** 상점 단건 충전에서만 전달한다. */
  storeTest?: boolean;
  storeRevision?: string;
  /** 이 상품에 쓸 수 있는 충전 2배 혜택. 있으면 이번 결제에 쓸지 고른 뒤에만 결제할 수 있다. */
  gift?: GiftChoice | null;
  /** 상점 단건 충전의 추가 안내(아직 받지 않은 쿠폰 받기) */
  notice?: ReactNode;
  children: ReactNode;
  className?: string;
  /** 강조색 버튼 (상품 목록에서 한 개만: 최고 혜택·추천 상품) */
  emphasis?: boolean;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  // 혜택이 다른 것으로 바뀌면 이전 선택을 이어 쓰지 않는다. null이면 아직 고르지 않은 상태다.
  const [choice, setChoice] = useState<{ gift: string; use: boolean } | null>(null);
  const giftKey = JSON.stringify([gift?.title, gift?.terms]);
  const useGift = !gift ? false : gift.auto ? true : choice?.gift === giftKey ? choice.use : null;
  // 쿠폰을 받거나 고른 내용, 잔액·적용 조건이 달라지면 이전 확인은 효력을 잃는다.
  const version = JSON.stringify([item, provider, room?.request, storeRevision, useGift]);
  const [agreedFor, setAgreed] = useState<string | null | false>(null);
  const agreed = agreedFor === version;
  const [pending, startTransition] = useTransition();
  const submitting = useRef(false);
  /** 이번에 연 확인 창에서 주문을 만들지 못했다 */
  const failedHere = useRef(false);
  const mock = provider === "mock";
  const test = provider === "toss" || room?.test || storeTest;
  const atStore = item.kind === "charge" && storeTest !== undefined;
  const storeCharge = !room && atStore;
  const fromRoom = !!room;
  const button = useRef<HTMLButtonElement>(null);
  const pay = usePayMethod(open && (provider === "firstpay" || provider === "toss"), item.kind, item.price);
  const description = () => {
    if (pay.loading) return "결제수단을 확인하고 있어요.";
    if (pay.unavailable) return "지금은 이 상품을 결제할 수 없어요.";
    if (pay.needsAdult) return "결제하기 전에 성인 인증이 필요해요.";
    if (provider !== "firstpay") return DESCRIPTION[provider];
    if (pay.method !== "card") return `${PAY_METHOD_LABEL[pay.method]} 결제창으로 이동해요.`;
    if (!pay.gateway) return DESCRIPTION.firstpay;
    return `${pay.gateway === "toss" ? "토스페이먼츠" : "한국결제네트웍스(KPN)"} 카드 결제창으로 이동해요.`;
  };
  const canSubmit = agreed && useGift !== null && !pending && !pay.loading && !pay.unavailable && !pay.needsAdult && !room?.updating && provider !== "none";
  const methodName = pay.method === "card" ? "카드" : PAY_METHOD_LABEL[pay.method];
  const payLabel = pay.choices.length > 1 && !pay.unavailable ? `${methodName}로 결제하기` : "결제하기";

  useEffect(() => {
    if (!atStore || !emphasis || provider === "none" || !button.current || typeof IntersectionObserver === "undefined") return;
    const target = button.current;
    // 작은 창에서 고정 상·하단 메뉴 뒤에 가려진 상품을 표시로 세지 않는다.
    let observer: IntersectionObserver;
    let counted = false;
    function observe() {
      observer?.disconnect();
      if (counted || document.visibilityState !== "visible") return;
      const top = document.querySelector("[data-app-header]")?.clientHeight ?? 0;
      const bottom = document.querySelector('nav[aria-label="하단 메뉴"]')?.clientHeight ?? 0;
      observer = new IntersectionObserver(entries => {
        const entry = entries.at(-1);
        if (counted || !target.isConnected || document.visibilityState !== "visible"
          || !entry?.isIntersecting || entry.intersectionRatio < 0.5) return;
        counted = true;
        observer.disconnect();
        trackEvent("store_offer_visible", { amount: item.price, test: !!test || mock, fromRoom });
      }, { rootMargin: `-${top}px 0px -${bottom}px 0px`, threshold: 0.5 });
      observer.observe(target);
    }
    observe();
    window.addEventListener("resize", observe);
    document.addEventListener("visibilitychange", observe);
    return () => {
      counted = true;
      observer?.disconnect();
      window.removeEventListener("resize", observe);
      document.removeEventListener("visibilitychange", observe);
    };
  }, [atStore, emphasis, provider, item.price, test, mock, fromRoom]);

  // A→B→A처럼 계정이나 혜택이 원래 상태로 돌아와도 이전 동의는 되살리지 않는다.
  if ((storeCharge || room) && agreedFor && !agreed) setAgreed(false);

  /** 확인 창을 스스로 닫은 자리. 결제로 넘어가거나 조건이 바뀌어 저절로 닫힌 것은 세지 않는다. */
  function trackClose() {
    if (!room && !atStore) return;
    const step = failedHere.current ? "error" : pay.loading ? "loading" : pay.unavailable ? "unavailable" : pay.needsAdult ? "adult"
      : useGift === null ? "coupon" : agreed ? "ready" : "consent";
    trackEvent(atStore ? "store_checkout_close" : "room_checkout_close", { step, amount: item.price, method: pay.method, test: !!test || mock, fromRoom });
  }

  function onOpenChange(next: boolean) {
    if (pending) return;
    if (!next && open) trackClose();
    setOpen(next);
    if (!next) reset();
  }

  function reset() {
    setAgreed(null);
    setChoice(null);
  }

  function onConfirm() {
    if (submitting.current || !canSubmit) return;
    submitting.current = true;
    const coupon = gift ? (useGift ? "use" : "keep") : "none";
    if (room && !atStore) trackEvent("room_checkout_consent", { amount: item.price, test: room.test, coupon });
    if (atStore) trackEvent("store_checkout_consent", { amount: item.price, test: !!test || mock, fromRoom, coupon });
    startTransition(async () => {
      try {
        const input = {
          kind: item.kind, productId: item.productId,
          store: storeCharge ? { revision: storeRevision ?? "", agreed: true as const } : undefined,
          room: room ? { ...room.request, agreed: true as const, attempt: crypto.randomUUID() } : undefined,
          useGift: gift ? useGift : undefined,
        };
        const failed = (message: string) => {
          failedHere.current = true;
          toast.error(message);
          reset();
          room?.refresh();
          if (storeCharge) {
            setOpen(false);
            router.refresh();
          }
        };
        if (mock) {
          const result = await purchaseMock(input);
          if (!result.ok) return failed(result.error);
          toast.success(`${result.data.orderName} 결제가 완료됐어요`, { description: "모의 결제라 실제로 청구되지 않아요." });
          setOpen(false);
          reset();
          room?.refresh();
          return;
        }
        const save = async (slot?: string) => !room || (!!slot && await room.onLeave(slot));
        const unsaved = "작성하던 글을 이 탭에 보관할 수 없어 결제창을 열지 않았어요. 글을 복사해 둔 뒤 입력창을 비우고 다시 시도해 주세요.";
        if (provider === "firstpay" || pay.method !== "card") {
          const checkout = await startCheckout({ ...input, method: pay.method, expectedGateway: pay.gateway });
          if (!checkout.ok) return failed(checkout.error);
          if (atStore || room) trackEvent(atStore ? "store_order_ready" : "room_order_ready", { test: !!test, fromRoom, method: pay.method });
          if (!(await save(checkout.data.slot))) return failed(unsaved);
          setOpen(false);
          reset();
          openCheckout(checkout.data, pay, { mobile: prefersMobileCheckout(), test: !!test });
          await new Promise((resolve) => setTimeout(resolve, REDIRECT_WAIT_MS));
          return;
        }

        if (room) return failed("토스 테스트 결제는 상점에서 이용해 주세요.");
        const checkout = await startTossCheckout(input);
        if (!checkout.ok) return failed(checkout.error);
        // 다이얼로그를 닫고 포커스 가두기가 풀린 뒤 결제창을 연다.
        setOpen(false);
        reset();
        await new Promise((resolve) => setTimeout(resolve, 200));
        try {
          await openTossPayment(checkout.data);
        } catch (err) {
          const { code, message } = tossError(err);
          await abandonTossCheckout({ orderId: checkout.data.orderId, code, message });
          if (code && TOSS_CANCEL_CODES.has(code)) toast("결제를 취소했어요");
          else toast.error(message);
        }
      } catch {
        failedHere.current = true;
        reset();
        toast.error("결제 상태를 확인하지 못했어요. 다시 시도하기 전에 결제 내역을 확인해 주세요.");
      } finally {
        submitting.current = false;
      }
    });
  }

  return (
    <>
      <Button
        ref={button}
        type="button"
        variant={emphasis ? "default" : "outline"}
        disabled={provider === "none" || pending || room?.updating}
        onClick={() => {
          if (room) {
            if (!atStore) trackEvent("room_product_select", { amount: item.price, test: room.test });
            room.refresh();
          }
          if (atStore) trackEvent("store_product_select", { amount: item.price, test: !!test || mock, fromRoom });
          failedHere.current = false;
          setOpen(true);
        }}
        className={cn("min-h-11 rounded-xl font-semibold tabular-nums", emphasis && "bg-brand text-white shadow-sm shadow-primary/20 hover:brightness-110", className)}
      >
        {pending && !open && <Loader2 className="animate-spin" />}
        {children}
      </Button>
      <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogContent showCloseButton={!pending} className="flex max-h-[90dvh] flex-col gap-0 overflow-hidden p-0">
          <DialogHeader className="shrink-0 px-4 pt-4 pb-3">
            <DialogTitle className="flex items-center gap-1.5">
              {mock ? <FlaskConical className="size-4 text-amber-300" /> : <CreditCard className="size-4 text-primary" />}
              {mock ? "모의 결제" : test ? "테스트 결제" : "결제하기"}
            </DialogTitle>
            <DialogDescription aria-live="polite" className="break-keep">{description()}{provider === "firstpay" && test && !pay.needsAdult && " 테스트 환경으로 실제 청구되지 않아요."}</DialogDescription>
          </DialogHeader>

          <div className="flex min-h-0 flex-col gap-4 overflow-y-auto overscroll-contain px-4 pt-1 pb-4 [&>*]:shrink-0">
            <div className="flex flex-col gap-3 rounded-xl border border-border/70 bg-muted/30 p-3.5">
              <div className="flex items-baseline justify-between gap-3">
                <span className="min-w-0 font-semibold">{item.title}</span>
                <span className="shrink-0 text-base font-bold tabular-nums">{won(item.price)}</span>
              </div>
              {item.details && item.details.length > 0 && (
                <ul className="flex flex-col gap-1 text-xs leading-relaxed text-muted-foreground">
                  {item.details.map((d) => (
                    <li key={d} className="flex gap-1.5">
                      <span aria-hidden>·</span>
                      {d}
                    </li>
                  ))}
                </ul>
              )}
            </div>

            <PayMethodPicker pay={pay} disabled={pending} />
            {pay.needsAdult ? <AdultCheck fromRoom={fromRoom} /> : <>
              {pay.adultUntil && <AdultChecked until={pay.adultUntil} />}
              {gift && <GiftPicker gift={gift} value={useGift} disabled={pending || room?.updating}
                onChange={(use) => { setChoice({ gift: giftKey, use }); setAgreed(null); }} />}
              {notice}
              {room && <fieldset className="min-w-0" disabled={pending}>{room.notice}</fieldset>}
              {(storeCharge || room) && agreedFor === false && (
                <p role="alert" className="text-sm font-medium">계정이나 충전 조건이 바뀌었어요. 내용을 다시 확인하고 동의해 주세요.</p>
              )}
              <label className="flex cursor-pointer items-start gap-2.5 text-xs leading-relaxed text-muted-foreground">
                <Checkbox checked={agreed} onCheckedChange={(v) => setAgreed(v === true ? version : null)} className="mt-0.5" disabled={pending || pay.loading || pay.unavailable || useGift === null || room?.updating} />
                <span>
                  상품 정보와 결제 유의사항(청약철회 기준, 보너스 환불 불가)을 확인했고, 결제에 동의해요.
                </span>
              </label>

              {useGift === null && <p className="text-[13px] font-medium text-primary">쿠폰을 이번에 쓸지 아껴둘지 먼저 골라 주세요.</p>}
            </>}
          </div>
          <DialogFooter className="mx-0 mb-0 shrink-0 flex-row p-3">
            <Button type="button" variant="outline" className="h-auto min-h-11 px-4 max-[360px]:px-2.5" onClick={() => onOpenChange(false)} disabled={pending}>
              취소
            </Button>
            {pay.needsAdult && !room ? (
              <div className="min-w-0 flex-1">
                <PhoneVerificationButton purpose="adult" returnTo={item.kind === "pass" ? "/store?tab=pass" : "/store"} available>
                  휴대폰으로 성인 인증하기
                </PhoneVerificationButton>
              </div>
            ) : (
              <Button type="button" onClick={onConfirm} disabled={!canSubmit} className="bg-brand h-auto min-h-11 min-w-0 flex-1 flex-wrap gap-x-1 py-2 font-semibold whitespace-normal text-white max-[360px]:px-1 max-[360px]:text-[13px]">
                {pending && <Loader2 className="animate-spin" />}
                {won(item.price)} {mock ? "모의 결제하기" : test ? "테스트 결제하기" : payLabel}
              </Button>
            )}
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
