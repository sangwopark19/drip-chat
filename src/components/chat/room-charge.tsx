"use client";

import { useCallback, useEffect, useRef, useState, useTransition, type ReactNode } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ChevronDown } from "lucide-react";
import { toast } from "sonner";
import { paidPointValidity } from "@/components/legal/policies/paid-validity";
import { formatDateTime } from "@/components/store/format";
import { PurchaseButton } from "@/components/store/purchase-dialog";
import { checkInRoom, getRoomOffer, refreshRoomBalance, registerRoomGift } from "@/lib/actions/room-wallet";
import { trackEvent } from "@/lib/analytics/track";
import { chargeQuote, repliesLeft, type ChargeProduct, type GiftTerms } from "@/lib/charge-quote";
import type { RoomBalance, RoomOffer } from "@/lib/chat/room-wallet";
import { EVENT_BONUS_DAYS, FREE_DAILY_LIMIT, POINT_NAME } from "@/lib/config";
import type { CostBreakdown } from "./chat-input";
import type { ChatModelInfo } from "./types";

const number = (value: number) => value.toLocaleString("ko-KR");
const points = (value: number) => `${number(value)}${POINT_NAME}`;
const actionClass = "min-h-10 cursor-pointer font-medium text-primary underline-offset-4 hover:underline disabled:opacity-50";

/** 사용자 잔액과 이 방에서 실제로 쓸 수 있는 금액은 다를 수 있다. 응답 도중 선차감액으로 구매를 권하지 않는다. */
export function useRoomBalance(
  roomId: string, initial: RoomBalance, total: number, paused: boolean, setTotal: (value: number) => void,
) {
  const router = useRouter();
  const [wallet, setWallet] = useState(initial);
  const sequence = useRef(0);
  const pausedPreviously = useRef(false);
  const reload = useCallback(async () => {
    const id = ++sequence.current;
    const result = await refreshRoomBalance(roomId).catch(() => null);
    if (!result || sequence.current !== id) return false;
    if (!result.ok) {
      router.refresh();
      return false;
    }
    setWallet(result.data);
    setTotal(result.data.points);
    return true;
  }, [roomId, setTotal, router]);

  useEffect(() => {
    if (paused) {
      sequence.current++;
      pausedPreviously.current = true;
      return;
    }
    const onVisible = () => {
      if (document.visibilityState === "visible") void reload();
    };
    const wait = Math.max(1000, wallet.refreshAt - Date.now() + 100);
    const timer = setTimeout(onVisible, wait);
    const onShow = (event: PageTransitionEvent) => { if (event.persisted) onVisible(); };
    window.addEventListener("pageshow", onShow);
    document.addEventListener("visibilitychange", onVisible);
    if (total !== wallet.points || pausedPreviously.current || Date.now() >= wallet.refreshAt) {
      pausedPreviously.current = false;
      void reload();
    }
    return () => {
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("pageshow", onShow);
    };
  }, [paused, total, wallet.points, wallet.refreshAt, reload]);
  return { wallet, reload };
}

function giftConditions(gift: GiftTerms) {
  const date = gift.endsAt ? `${formatDateTime(new Date(gift.endsAt.getTime() - 1))}까지(한국 시간) · ` : "";
  const cap = gift.maxBonus != null ? `최대 ${points(gift.maxBonus)} · ` : "";
  return `${date}계정당 한 번 · ${cap}선물 ${gift.bonusDays}일 · 상품 보너스와 스텝업 대신 적용`;
}

type Props = {
  roomId: string;
  own: boolean;
  bonusOnly: boolean;
  model: ChatModelInfo;
  models: ChatModelInfo[];
  wallet: RoomBalance;
  cost: CostBreakdown;
  insufficient: string;
  onModel: (modelId: string) => void;
  onLeave: (slot: string) => Promise<boolean>;
  onRefresh: () => Promise<boolean>;
  onDismiss: () => void;
  notice: ReactNode;
};

/** 대화 본문 끝의 일반 항목이다. 실제 구매를 선택한 뒤에만 결제 동의를 연다. */
export function RoomCharge({ roomId, own, bonusOnly, model, models, wallet, cost, insufficient,
  onModel, onLeave, onRefresh, onDismiss, notice }: Props) {
  const [offer, setOffer] = useState<RoomOffer | null>(null);
  const seq = useRef(0);
  const [error, setError] = useState(false);
  const [updating, start] = useTransition();
  const [later, setLater] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const firstProduct = useRef<HTMLDivElement>(null);
  const seen = useRef(false);
  const left = repliesLeft(wallet.spendable, cost.total);
  const canPay = !bonusOnly && !own && cost.total > 0;
  const available = offer && canPay && offer.products.length > 0;

  const update = useCallback(async (balance = false) => {
    const id = ++seq.current;
    const [result, fresh] = await Promise.all([getRoomOffer(roomId).catch(() => null), balance ? onRefresh() : true]);
    if (seq.current !== id) return;
    setError(!result?.ok || !fresh);
    setOffer(result?.ok && fresh ? result.data : null);
  }, [roomId, onRefresh]);
  const refresh = useCallback(() => start(() => update(true)), [update]);

  useEffect(() => {
    let active = true;
    queueMicrotask(() => {
      if (!active) return;
      if (left !== null && left <= 2) trackEvent("room_low", { empty: left === 0 });
      void update();
    });
    return () => { active = false; };
  }, [update, left]);
  useEffect(() => {
    if (!offer) return;
    const reload = () => { if (document.visibilityState === "visible") start(() => update()); };
    const deadline = Math.min(wallet.refreshAt, (offer.gift ?? offer.eligible)?.endsAt?.getTime() ?? Infinity);
    const timer = setTimeout(reload, Math.max(1000, deadline - Date.now() + 100));
    document.addEventListener("visibilitychange", reload);
    return () => {
      document.removeEventListener("visibilitychange", reload);
      clearTimeout(timer);
    };
  }, [offer, wallet.refreshAt, update]);
  useEffect(() => {
    const element = firstProduct.current;
    if (!available || !element || seen.current || typeof IntersectionObserver === "undefined") return;
    let visible = false;
    const report = () => {
      if (visible && !seen.current && document.visibilityState === "visible") {
        seen.current = true;
        trackEvent("room_offer_visible", { test: !!offer?.test });
      }
    };
    const observer = new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting && entry.intersectionRatio >= 0.5;
      report();
    }, { threshold: 0.5 });
    observer.observe(element);
    document.addEventListener("visibilitychange", report);
    return () => {
      observer.disconnect();
      document.removeEventListener("visibilitychange", report);
    };
  }, [available, later, offer?.test]);

  const register = () => start(async () => {
    const result = await registerRoomGift(roomId).catch(() => null);
    if (result?.ok) {
      toast.success("쿠폰을 등록했어요. 적용된 금액을 확인해 주세요.");
      trackEvent("room_coupon_registered", { test: !!offer?.test });
    } else toast.error(result?.error ?? "쿠폰을 확인하지 못했어요.");
    await update(true);
  });

  const checkIn = () => start(async () => {
    const result = await checkInRoom(roomId).catch(() => null);
    if (result?.ok) {
      toast.success(`출석으로 ${points(result.data.reward)}을 받았어요. ${EVENT_BONUS_DAYS}일 안에 써 주세요.`);
      trackEvent("room_attendance");
      onDismiss();
    } else toast.error(result?.error ?? "출석을 확인하지 못했어요.");
    await update(true);
  });

  const pass = wallet.passes.some(p => p.kind === "unlimited");
  const modelPrice = (m: ChatModelInfo) => pass && m.tier === "standard" ? 0 : m.cost;
  const cheaper = models.filter(m => modelPrice(m) < cost.base && (m.cost > 0 || wallet.freeUsed < FREE_DAILY_LIMIT))
    .sort((a, b) => modelPrice(a) - modelPrice(b))[0];
  const extras = [
    cost.extraMax > 0 && `출력·생각 최대 +${points(cost.extraMax)}`,
    cost.lorebookExtra && "적용된 로어북",
    "장면 이미지",
  ].filter(Boolean).join(", ");
  const counts = (added: number) => `기본 약 ${number(repliesLeft(wallet.spendable + added, cost.total) ?? 0)}회`;
  const coupon = (product: ChargeProduct) => {
    if (!offer) return null;
    const gift = offer.gift ?? offer.eligible;
    if (!gift) return null;
    const amount = chargeQuote(product, gift, offer.rate);
    return (
      <details className="break-keep text-xs leading-relaxed text-muted-foreground">
        <summary className="cursor-pointer py-1.5 text-[13px] font-medium text-primary">
          {offer.gift ? `충전 쿠폰 적용 · 선물 ${points(amount.present)} 포함` : `쿠폰 등록 후 충전하면 ${counts(amount.total)}`}
        </summary>
        <p>{gift.title} · {giftConditions(gift)}. {offer.verificationRequired && "이메일 인증 후 등록할 수 있어요. "}다음 충전 한 건에 적용돼요.</p>
        {offer.eligible && <button type="button" className={actionClass} disabled={updating} onClick={register}>쿠폰 등록하기</button>}
      </details>
    );
  };

  const productButton = (product: ChargeProduct, primary: boolean) => {
    if (!offer) return null;
    const { present, total, step, bonus } = chargeQuote(product, offer.gift, offer.rate);
    const validity = paidPointValidity(offer.day);
    const details = [
      offer.test ? `테스트 지급 ${points(product.amount)} · 실제로 청구되지 않아요.` : `충전 ${points(product.amount)} · ${validity.short}, 요청 시 연장 가능`,
      ...(present && offer.gift ? [`선물 ${points(present)} · 받은 날부터 ${offer.gift.bonusDays}일, 환불 불가. 전액 환불 시 남은 선물도 회수돼요.`]
        : bonus ? [`보너스 ${points(bonus)}${step ? `(예상 스텝업 ${number(step)} 포함)` : ""} · 유효기간 없음, 환불 불가`] : []),
      `이 방 잔액 ${points(wallet.spendable)} 포함 ${counts(total)} · ${model.name} 1회 ${points(cost.total)}`,
      `${extras} 등은 추가 차감돼요. 잔액과 혜택은 결제 시점에 달라질 수 있어요.`,
      "결제 후 7일 안에 사용하지 않은 충전분만 청약철회할 수 있어요.",
    ];
    return (
      <PurchaseButton key={product.id} provider={offer.provider} emphasis={primary} className="w-full px-2 text-[13px]"
        item={{ kind: "charge", productId: product.id, price: product.price, title: `${points(total)} 단건 충전`, details }}
        room={{
          request: { roomId, modelId: model.id, fixed: cost.total, spendable: wallet.spendable, revision: offer.revision },
          notice: <div className="grid min-w-0 gap-2">
            {coupon(product)}
            {notice}
            <p className="break-keep text-xs leading-relaxed text-muted-foreground">
              {offer.provider === "mock"
                ? "모의 결제 후에도 이 방에 머물러요. 작성하던 글은 자동 전송되지 않아요."
                : "‘이어서 대화하기’로 돌아올 수 있도록 주문에 이 방을 연결해요. 방을 삭제하면 연결이 끊겨요. 결제창으로 이동할 때 쓰던 글과 읽던 위치를 이 탭에 암호화해 두고 45분 안에 한 번만 복원해요. 글은 직접 보내야 해요."}
            </p>
          </div>,
          test: offer.test, updating, onLeave, refresh,
        }}>
        {number(product.price)}원 {offer.test ? "테스트 " : ""}충전 · {counts(total)}
      </PurchaseButton>
    );
  };

  if (later && !insufficient) return (
    <div className="text-center text-xs">
      <button type="button" className={actionClass} onClick={() => setLater(false)}>잔액과 이어갈 방법 보기</button>
    </div>
  );

  return (
    <section aria-label="이 방에서 이어가기" className="mx-auto flex w-full max-w-md flex-col gap-1.5 rounded-2xl border bg-card p-3.5 text-[13px] leading-relaxed sm:p-4">
      <div role="status" className="break-keep">
        <p className="font-semibold">{left === 0 ? "기본 답변 한 번에 필요한 잔액이 부족해요" : left === null ? "잔액을 확인해 주세요" : `기본 답변 약 ${left}회 남았어요`}</p>
        <p className="text-muted-foreground">{bonusOnly ? "보너스만 사용 가능" : "이 방에서 사용 가능"} {points(wallet.spendable)} · {model.name} 1회 {points(cost.total)}</p>
        {insufficient && <p className="text-sm text-destructive">{insufficient}</p>}
        {bonusOnly && <p className="text-xs text-muted-foreground">이 작품은 충전한 크라운을 사용할 수 없어요. 출석 등으로 받은 보너스를 이용해 주세요.</p>}
      </div>
      {available && offer && (
        <div>
          <div className="flex flex-wrap items-center justify-between gap-x-2">
            {coupon(offer.products[0])}
            <button type="button" aria-expanded={expanded} onClick={() => setExpanded(!expanded)} className="ml-auto inline-flex min-h-9 items-center gap-1 text-xs font-medium">
              {expanded ? "다른 금액 접기" : "다른 금액 보기"}<ChevronDown className="size-3.5" />
            </button>
          </div>
          <div ref={firstProduct}>{productButton(offer.products[0], true)}</div>
          {expanded && <div className="mt-1.5 grid gap-1.5">{offer.products.slice(1).map(p => productButton(p, false))}</div>}
          <p className="mt-1.5 break-keep text-xs text-muted-foreground">지금 잔액을 포함한 예상 횟수예요. {extras} 등은 별도예요.</p>
        </div>
      )}
      {offer?.reviewStore && <Link href="/store" className={actionClass}>상점에서 토스 테스트 결제하기</Link>}
      {offer && canPay && !offer.reviewStore && !available && <p className="text-xs text-muted-foreground">지금은 충전할 수 없어요.</p>}
      {error && <button className={actionClass} onClick={refresh}>혜택 다시 확인하기</button>}
      {offer?.needsVerify && <Link href="/settings/account" target="_blank" rel="noreferrer" className={actionClass}>이메일 인증 후 보상 받기</Link>}
      <div className="flex flex-wrap items-center gap-x-3 text-xs">
        {cheaper && (
          <button type="button" className={actionClass} onClick={() => onModel(cheaper.id)}>
            {cheaper.name}로 변경 · 기본 {points(modelPrice(cheaper) + cost.note + cost.memory)}
          </button>
        )}
        {offer && !offer.needsVerify && (offer.checked
          ? <span className="text-muted-foreground">오늘 출석 완료</span>
          : <button type="button" className={actionClass} disabled={updating} onClick={checkIn}>출석하기</button>)}
        <button type="button" className="ml-auto min-h-10 font-medium text-muted-foreground" onClick={() => { onDismiss(); setLater(true); }}>나중에</button>
      </div>
    </section>
  );
}
