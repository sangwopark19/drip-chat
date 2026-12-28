"use client";

import { useCallback, useEffect, useRef, useState, useTransition, type ReactNode, type Ref } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ChevronDown, Gift } from "lucide-react";
import { toast } from "sonner";
import { paidPointValidity } from "@/components/legal/policies/paid-validity";
import { ChargeFeedback } from "@/components/store/charge-feedback";
import { ChargeOffer, registerOffer } from "@/components/store/charge-offer";
import { couponPreview, giftChoice } from "@/components/store/charge-preview";
import { GiftAmount } from "@/components/store/gift-ticket";
import { PurchaseButton } from "@/components/store/purchase-dialog";
import { Button, buttonVariants } from "@/components/ui/button";
import { checkInRoom, getRoomOffer, refreshRoomBalance, registerRoomGift } from "@/lib/actions/room-wallet";
import { trackEvent } from "@/lib/analytics/track";
import { chargeQuote, freeRepliesFor, freeWay, repliesLeft, type ChargeProduct } from "@/lib/charge-quote";
import type { RoomBalance, RoomOffer, RoomOutput } from "@/lib/chat/room-wallet";
import { CHECKIN_REWARD, EVENT_BONUS_DAYS, FREE_DAILY_LIMIT, POINT_NAME } from "@/lib/config";
import { withJosa } from "@/lib/josa";
import { cn } from "@/lib/utils";
import type { CostBreakdown } from "./chat-input";
import { useChatSettings } from "./settings-store";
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

type Props = {
  roomId: string;
  own: boolean;
  bonusOnly: boolean;
  model: ChatModelInfo;
  models: ChatModelInfo[];
  wallet: RoomBalance;
  cost: CostBreakdown;
  costOf: (model: ChatModelInfo) => CostBreakdown;
  onBaseLength: () => void;
  insufficient: string;
  resumePinned: boolean;
  onResume: () => void;
  onStore?: () => void;
  onModel: (modelId: string) => void;
  onLeave: (slot: string) => Promise<boolean>;
  onRefresh: () => Promise<boolean>;
  onDismiss: (reason: "later" | "attendance") => void;
  notice: ReactNode;
};

/** 대화 본문 끝의 일반 항목이다. 실제 구매를 선택한 뒤에만 결제 동의를 연다. */
export function RoomCharge({ roomId, own, bonusOnly, model, models, wallet, cost, costOf, onBaseLength, insufficient,
  onModel, onLeave, onRefresh, onDismiss, onStore, onResume, resumePinned, notice }: Props) {
  const [offer, setOffer] = useState<RoomOffer | null>(null);
  const seq = useRef(0);
  const [error, setError] = useState(false);
  const [updating, start] = useTransition();
  const [later, setLater] = useState(false);
  const [feedback, setFeedback] = useState<"off" | "optional" | "done">("off");
  const [expanded, setExpanded] = useState(false);
  const firstProduct = useRef<HTMLDivElement>(null);
  const seen = useRef(false);
  const spendable = wallet.spendable + (wallet.attendByChat ? CHECKIN_REWARD : 0);
  const left = repliesLeft(spendable, cost.total);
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
    const deadline = Math.min(wallet.refreshAt, (offer.gift ?? offer.eligible ?? offer.verifyGift)?.endsAt?.getTime() ?? Infinity);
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
    if (!offer?.eligible) return;
    await registerOffer("room", offer.test, () => registerRoomGift(roomId));
    await update(true);
  });

  const checkIn = () => start(async () => {
    const result = await checkInRoom(roomId).catch(() => null);
    if (result?.ok) {
      toast.success(`출석으로 ${points(result.data.reward)}을 받았어요. ${EVENT_BONUS_DAYS}일 안에 써 주세요.`);
      trackEvent("room_attendance");
      onDismiss("attendance");
    } else toast.error(result?.error ?? "출석을 확인하지 못했어요.");
    await update(true);
  });

  const { outputMultiplier, thinkingEffort } = useChatSettings();
  const priceOf = (m: ChatModelInfo) => costOf(m).total;
  // cost는 충전으로 받는 횟수를 세는 원래 값, priceOf는 오늘 무료 답변까지 반영해 지금 나가는 값이다.
  const freeLeft = freeRepliesFor(wallet, model.id);
  const extra = cost.length + cost.thinking;
  const freeModel = models.find(m => m.id === wallet.freeReply?.modelId);
  // 다음 답변을 못 받을 때만 충전보다 앞세운다. 한두 번 남았을 때는 아래 작은 선택지로 충분하다.
  const free = left === 0 || insufficient ? freeWay(wallet, freeModel ? costOf(freeModel) : null, spendable) : null;
  const freeKind = free?.kind;
  // 결제한 적 있는 회원에게는 충전 상품이 먼저다. 상품을 불러오는 동안 순서가 뒤바뀌지 않게 무료 방법도 함께 기다린다.
  const chargeFirst = wallet.paidBefore && canPay && (offer ? offer.products.length > 0 : !error);
  const freeShown = chargeFirst && !offer ? undefined : freeKind;
  useEffect(() => {
    if (freeShown) trackEvent("room_free_visible", { kind: freeShown, first: !chargeFirst });
  }, [freeShown, chargeFirst]);
  const continueFree = () => {
    if (free?.kind !== "use" || !freeModel) return;
    trackEvent("room_free_select", { reset: free.reset, first: !chargeFirst });
    if (free.reset) onBaseLength();
    onModel(freeModel.id);
  };
  // 무료 답변 버튼이 있으면 다른 모델은 권하지 않고, 지금 잔액으로 보낼 수 없는 모델도 권하지 않는다.
  const cheaper = freeKind === "use" ? undefined
    : models.filter(m => priceOf(m) < priceOf(model) && priceOf(m) <= spendable && (m.cost > 0 || wallet.freeUsed < FREE_DAILY_LIMIT))
      .sort((a, b) => priceOf(a) - priceOf(b))[0];
  function postpone() {
    if (available && offer && window.__dripAnalytics?.visit?.()) {
      trackEvent("room_offer_later", { test: offer.test });
      if (feedback !== "done") setFeedback("optional");
    }
    onDismiss("later");
    setLater(true);
  }

  const freeWays = free && <FreeWay way={free} quiet={chargeFirst} wallet={wallet} updating={updating} onUse={continueFree} onAttend={checkIn} />;

  if (later && !insufficient) return (
    <div className="text-center text-xs" data-track-mask>
      <button type="button" className={actionClass} onClick={() => setLater(false)}>잔액과 이어갈 방법 보기</button>
      <button type="button" className={actionClass + " ml-3"} onClick={onResume}>
        {resumePinned ? "이어보기 고정 관리" : "이 방 이어보기에 고정"}
      </button>
      {feedback === "optional" && available && offer && (
        <ChargeFeedback surface="room" test={offer.test} onDone={() => setFeedback("done")} />
      )}
      {feedback === "done" && <p role="status" className="text-muted-foreground">의견을 남겨 주셔서 고마워요.</p>}
    </div>
  );

  return (
    <section aria-label="이 방에서 이어가기" className="mx-auto flex w-full max-w-md flex-col gap-1.5 rounded-2xl border bg-card p-3.5 text-[13px] leading-relaxed sm:p-4">
      <div role="status" className="break-keep">
        <p className="font-semibold">{free?.kind === "use" && freeLeft === 0 && !chargeFirst ? "크라운이 모자라도 오늘 더 이어갈 수 있어요" : freeLeft > 0 ? `오늘 무료 답변 ${freeLeft}회 남았어요` : left === 0 ? "다음 답변을 받으려면 잔액이 더 필요해요" : left === null ? "잔액을 확인해 주세요" : `답변 약 ${left}회 남았어요`}</p>
        <p className="text-muted-foreground">{bonusOnly ? "보너스만 사용 가능" : "이 방에서 사용 가능"} {points(wallet.spendable)} · {model.name} 1회 {points(cost.total)}</p>
        {wallet.attendByChat && <p className="text-xs text-muted-foreground">오늘 첫 대화를 보내면 출석 보상 {points(CHECKIN_REWARD)}이 먼저 들어와요.</p>}
        {insufficient && <p className="text-sm text-destructive">{insufficient}</p>}
        {bonusOnly && <p className="text-xs text-muted-foreground">이 작품은 충전한 크라운을 사용할 수 없어요. 출석 등으로 받은 보너스를 이용해 주세요.</p>}
      </div>
      {!chargeFirst && freeWays}
      {available && offer && (
        <RoomProducts quiet={!chargeFirst && (freeKind === "use" || freeKind === "attend")} roomId={roomId} model={model} cost={cost} output={{ outputMultiplier, thinkingEffort }} wallet={wallet} offer={offer}
          expanded={expanded} toggle={() => setExpanded(!expanded)} firstProduct={firstProduct}
          updating={updating} register={register} onLeave={onLeave} refresh={refresh} notice={notice} />
      )}
      {chargeFirst && offer && freeWays}
      {offer?.reviewStore && <Link href="/store" className={actionClass}>상점에서 토스 테스트 결제하기</Link>}
      {offer && canPay && !offer.reviewStore && !available && <p className="text-xs text-muted-foreground">지금은 충전할 수 없어요.</p>}
      {error && <button className={actionClass} onClick={refresh}>혜택 다시 확인하기</button>}
      {offer?.needsVerify && freeKind !== "verify" && !(available && offer.verifyGift) && <Link href="/settings/account" target="_blank" rel="noreferrer" className={actionClass}>이메일 인증 후 출석·쿠폰 이용하기 (새 탭)</Link>}
      <div className="flex flex-wrap items-center gap-x-3 text-xs">
        {extra > 0 && (freeKind !== "use" || cost.total - extra <= spendable) && (
          <button type="button" className={actionClass} onClick={onBaseLength}>
            기본 길이로 변경 · 1회 {points(priceOf(model) - extra)}
          </button>
        )}
        {cheaper && (
          <button type="button" className={actionClass} onClick={() => onModel(cheaper.id)}>
            {cheaper.name}로 변경 · {freeRepliesFor(wallet, cheaper.id) > 0 ? `오늘 무료 ${freeRepliesFor(wallet, cheaper.id)}회` : `1회 ${points(priceOf(cheaper))}`}
          </button>
        )}
        {offer && !offer.needsVerify && (offer.checked
          ? <span className="text-muted-foreground">오늘 출석 완료</span>
          : freeKind !== "attend" && <button type="button" className={actionClass} disabled={updating} onClick={checkIn}>출석하기 · 기본 +{points(CHECKIN_REWARD)}{wallet.freeReply && ` · ${wallet.freeReply.name} 무료 ${wallet.freeReply.limit}회`}</button>)}
        {available && onStore && <Link className={cn(actionClass, "inline-flex items-center")} href="/store?from=chat" onNavigate={onStore}>상점에서 비교하기</Link>}
        <button type="button" className="ml-auto min-h-10 font-medium text-muted-foreground" onClick={postpone}>나중에</button>
      </div>
    </section>
  );
}

/** 결제 없이 이어갈 방법. 충전 상품보다 먼저 보여 주고, 충전이 먼저인 회원에게는 그 아래에 조용히 둔다(quiet). 무료 횟수를 운영하지 않으면 출석 보상만 안내한다. */
function FreeWay({ way, quiet, wallet, updating, onUse, onAttend }: {
  quiet: boolean;
  way: NonNullable<ReturnType<typeof freeWay>>; wallet: RoomBalance; updating: boolean; onUse: () => void; onAttend: () => void;
}) {
  const free = wallet.freeReply;
  const daily = `${points(CHECKIN_REWARD)}${free ? ` + ${free.name} 무료 답변 ${free.limit}회` : ""}`;
  const variant = quiet ? "outline" : "default";
  const button = cn("h-auto min-h-11 w-full whitespace-normal break-keep rounded-xl py-2 font-semibold", !quiet && "bg-brand text-white hover:brightness-110");
  return (
    <div className={cn("grid gap-1.5 rounded-xl p-3 break-keep", quiet ? "border" : "bg-primary/8")}>
      {way.kind === "use" && free && <>
        <Button type="button" variant={variant} className={button} onClick={onUse}>
          무료 답변 {free.left}회로 이어가기
        </Button>
        <p className="text-xs text-muted-foreground">
          {free.name} 모델{way.reset && "과 기본 답변 길이"}로 바뀌고 지금까지의 대화는 그대로 이어져요. 오늘 자정까지 쓸 수 있고, 내일 출석하면 {withJosa(daily, "를")} 또 드려요.
        </p>
      </>}
      {way.kind === "attend" && (
        <Button type="button" variant={variant} className={button} disabled={updating} onClick={onAttend}>오늘 출석하고 {daily} 받기</Button>
      )}
      {way.kind === "verify" && <>
        <Link href="/settings/account" target="_blank" rel="noreferrer" className={buttonVariants({ variant, className: button })}>
          이메일 인증하고 무료로 이어가기
        </Link>
        <p className="text-xs text-muted-foreground">새 탭에서 인증하면 매일 출석으로 {withJosa(daily, "를")} 받을 수 있어요.</p>
      </>}
      {way.kind === "tomorrow" && (
        <p className="flex items-start gap-2">
          <Gift className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden />
          <span><strong className="block">내일 출석하면 무료로 이어갈 수 있어요</strong>{daily} · 자정이 지나면 받을 수 있어요.</span>
        </p>
      )}
    </div>
  );
}

/** 이 방에서 연 상점과 대화방이 같은 상품·쿠폰 계산과 결제 확인 절차를 사용한다. */
export function RoomProducts({ roomId, model, cost, output, wallet, offer, expanded, toggle, firstProduct,
  updating, register, onLeave, refresh, notice, store = false, quiet = false }: Pick<Props, "roomId" | "wallet" | "onLeave" | "notice"> & {
  model: Pick<ChatModelInfo, "id" | "name">;
  cost: Pick<CostBreakdown, "total">;
  /** 이 기기에서 고른 답변 길이·생각 (주문할 때 서버가 같은 1회 값을 다시 계산한다) */
  output?: RoomOutput;
  offer: RoomOffer;
  expanded: boolean;
  toggle?: () => void;
  firstProduct?: Ref<HTMLDivElement>;
  updating: boolean;
  register: () => void;
  refresh: () => void;
  store?: boolean;
  /** 무료로 이어갈 버튼을 앞세울 때 충전 버튼은 강조하지 않는다 */
  quiet?: boolean;
}) {
  const counts = (added: number) => `약 ${number(repliesLeft(wallet.spendable + added, cost.total) ?? 0)}회`;
  const coupon = (product: ChargeProduct, inDialog = false) => {
    const gift = offer.gift ?? offer.eligible ?? offer.verifyGift;
    if (!gift) return null;
    const state = offer.gift ? "registered" : offer.needsVerify ? "verify" : "eligible";
    const preview = couponPreview(gift, state, product, wallet.spendable, cost.total);
    return preview && <ChargeOffer newTab preview={preview} surface={store ? "store" : "room"} test={offer.test}
      inDialog={inDialog} disabled={updating} onRegister={register} />;
  };

  const productButton = (product: ChargeProduct, primary: boolean) => {
    const choice = giftChoice(product, offer.gift, offer.rate, offer.products, cost.total, wallet.spendable);
    const { total, step, bonus } = chargeQuote(product, null, offer.rate);
    const validity = paidPointValidity(offer.day);
    const details = [
      offer.test ? `테스트 지급 ${points(product.amount)} · 실제로 청구되지 않아요.` : `충전 ${points(product.amount)} · ${validity.short}, 요청 시 연장 가능`,
      ...(!choice && bonus ? [`보너스 ${points(bonus)}${step ? `(예상 스텝업 ${number(step)} 포함)` : ""} · 유효기간 없음, 환불 불가`] : []),
      choice ? `대화 횟수는 이 방 잔액 ${points(wallet.spendable)}을 포함해 ${model.name} 1회 ${points(cost.total)}으로 계산했어요.`
        : `이 방 잔액 ${points(wallet.spendable)} 포함 ${counts(total)} · ${model.name} 1회 ${points(cost.total)}`,
      "장면 이미지와 음성은 따로 차감돼요. 잔액과 혜택은 결제 시점에 달라질 수 있어요.",
      "결제 후 7일 안에 사용하지 않은 충전분만 청약철회할 수 있어요.",
    ];
    const button = (
      <PurchaseButton key={product.id} provider={offer.provider} storeTest={store ? offer.test : undefined} emphasis={primary}
        className={choice ? "min-w-26 shrink-0 text-[13px]" : "h-auto w-full whitespace-normal break-keep px-2 py-2 text-[13px]"} gift={choice}
        item={{ kind: "charge", productId: product.id, price: product.price, title: `${points(choice ? product.amount : total)} 단건 충전`, details }}
        room={{
          request: { roomId, modelId: model.id, ...output, fixed: cost.total, spendable: wallet.spendable, revision: offer.revision },
          notice: <div className="grid min-w-0 gap-2">
            {!offer.gift && coupon(product, true)}
            {notice}
            <p className="break-keep text-xs leading-relaxed text-muted-foreground">
              {offer.provider === "mock"
                ? "모의 결제 후에도 작성하던 글은 자동 전송되지 않아요."
                : "‘이어서 대화하기’로 돌아올 수 있도록 주문에 이 방을 연결해요. 방을 삭제하면 연결이 끊겨요. 결제창으로 이동할 때 쓰던 글과 읽던 위치를 이 탭에 암호화해 두고 45분 안에 한 번만 복원해요. 글은 직접 보내야 해요."}
            </p>
          </div>,
          test: offer.test, updating, onLeave, refresh,
        }}>
        {number(product.price)}원 {offer.test ? "테스트 " : ""}충전{!choice && ` · ${counts(total)}`}
      </PurchaseButton>
    );
    return choice ? (
      <div key={product.id} className="flex items-center gap-2 border-t pt-2">
        <div className="min-w-0 flex-1">
          <GiftAmount base={choice.base} total={choice.use.total} extra={choice.use.extra} count={choice.use.count} when={choice.auto ? undefined : "쿠폰 쓰면"}
            className={choice.theme === "christmas" ? "text-[#8f1730] dark:text-[#ffb3bf]" : "text-primary"} />
          {!choice.auto && <p className="text-xs break-keep text-muted-foreground">아껴두면 {points(choice.keep.total)}{choice.keep.count && ` · ${choice.keep.count}`}</p>}
        </div>
        {button}
      </div>
    ) : button;
  };

  return (
    <div className="grid min-w-0 gap-1.5">
      {coupon(offer.products.find(p => p.price === 10_000 && !offer.gift?.products) ?? offer.products.findLast(p => offer.gift?.products?.includes(p.id)) ?? offer.products[0])}
      <div ref={firstProduct}>{productButton(offer.products[0], !quiet)}</div>
      <p className="break-keep text-xs text-muted-foreground">
        단건 충전 · 결제 전 확인창이 열려요. 충전 후 이 방에서 이어갈 수 있어요.
      </p>
      <div className="flex flex-wrap items-center justify-between gap-x-2">
        <p className="flex-1 basis-40 break-keep text-xs text-muted-foreground">잔액을 포함한 횟수예요. 장면 이미지와 음성은 뺐어요.</p>
        {toggle && offer.products.length > 1 && <button type="button" aria-expanded={expanded} onClick={toggle}
          className="ml-auto inline-flex min-h-10 items-center gap-1 text-xs font-medium">
          {expanded ? "다른 금액 접기" : "다른 금액 보기"}<ChevronDown className="size-3.5" />
        </button>}
      </div>
      {expanded && offer.products.slice(1).map(p => productButton(p, false))}
    </div>
  );
}
