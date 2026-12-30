"use client";

import { useCallback, useEffect, useRef, useState, useTransition, type ReactNode, type Ref } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ChevronDown, X } from "lucide-react";
import { toast } from "sonner";
import { paidPointValidity } from "@/components/legal/policies/paid-validity";
import { ChargeFeedback } from "@/components/store/charge-feedback";
import { ChargeOffer, CouponLine, registerOffer } from "@/components/store/charge-offer";
import { couponPreview, giftChoice } from "@/components/store/charge-preview";
import { GiftAmount } from "@/components/store/gift-ticket";
import { PurchaseButton } from "@/components/store/purchase-dialog";
import { Button, buttonVariants } from "@/components/ui/button";
import { checkInRoom, getRoomOffer, refreshRoomBalance, registerRoomGift } from "@/lib/actions/room-wallet";
import { trackEvent } from "@/lib/analytics/track";
import { chargeQuote, freeRepliesFor, freeWay, repliesLeft, type ChargeProduct } from "@/lib/charge-quote";
import type { RoomBalance, RoomOffer, RoomOutput } from "@/lib/chat/room-wallet";
import { CHECKIN_REWARD, EVENT_BONUS_DAYS, FREE_DAILY_LIMIT, POINT_NAME } from "@/lib/config";
import { cn } from "@/lib/utils";
import type { CostBreakdown } from "./chat-input";
import { NextFree, ReturnAction, TalkOpinion, useReturnVisit } from "./return-visit";
import { useChatSettings } from "./settings-store";
import type { ChatModelInfo } from "./types";

const number = (value: number) => value.toLocaleString("ko-KR");
const points = (value: number) => `${number(value)}${POINT_NAME}`;
const actionClass = "min-h-10 cursor-pointer font-medium text-primary underline-offset-4 hover:underline disabled:opacity-50";
/** 왼쪽에 할 일, 오른쪽에 값과 받는 것을 적는 한 줄 버튼 */
const splitClass = "h-auto min-h-12 w-full flex-wrap justify-between gap-x-3 gap-y-0 whitespace-normal break-keep rounded-xl px-4 py-2 text-left text-sm font-semibold tabular-nums";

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

  // 오늘 무료 답변을 다 쓴 카드. 제목 대신 남은 시간을 보여 주고, 충전 아래에 다시 오게 하는 버튼 하나를 둔다.
  const spent = freeKind === "tomorrow";
  const visit = useReturnVisit(spent && !later);
  const waiting = canPay && !offer && !error;
  const freeButton = free && !spent && <FreeWay way={free} quiet={chargeFirst} wallet={wallet} updating={updating} onUse={continueFree} onAttend={checkIn} />;

  if (later && !insufficient) return (
    <div className="text-center text-xs" data-track-mask>
      <button type="button" className={actionClass} onClick={() => setLater(false)}>이어갈 방법</button>
      <button type="button" className={actionClass + " ml-4"} onClick={onResume}>{resumePinned ? "고정 관리" : "홈에 고정"}</button>
      {feedback === "optional" && available && offer && (
        <ChargeFeedback surface="room" test={offer.test} onDone={() => setFeedback("done")} />
      )}
      {feedback === "done" && <p role="status" className="text-muted-foreground">고마워요</p>}
    </div>
  );

  const baseTotal = cost.total - extra;
  return (
    <section aria-label="이 방에서 이어가기" className="relative mx-auto flex w-full max-w-md flex-col gap-2 rounded-2xl border bg-card p-4 text-[13px] leading-relaxed">
      <button type="button" aria-label="나중에" onClick={postpone}
        className="absolute top-1.5 right-1.5 grid size-10 place-items-center rounded-full text-muted-foreground hover:bg-accent"><X className="size-4" aria-hidden /></button>
      {spent ? <NextFree wallet={wallet} /> : (
        <div role="status" className="pr-8 break-keep">
          <p className="text-base font-bold">{freeLeft > 0 ? `오늘 무료 ${freeLeft}회 남았어요` : left === null ? "잔액을 확인해 주세요" : left > 0 ? `약 ${left}회 남았어요` : "크라운이 모자라요"}</p>
          <p className="text-xs text-muted-foreground">
            {points(wallet.spendable)}{wallet.attendByChat && ` + 출석 ${points(CHECKIN_REWARD)}`} · 1회 {points(cost.total)}
          </p>
        </div>
      )}
      {bonusOnly && <p className="text-center text-xs text-muted-foreground">보너스 {POINT_NAME}으로만 대화하는 작품이에요</p>}
      {/* 이 화면의 계산으로는 보낼 수 있는데 서버가 거절했을 때만 이유를 보여 준다. */}
      {insufficient && left !== 0 && <p role="alert" className="text-destructive">{insufficient}</p>}
      {!chargeFirst && freeButton}
      {waiting && <div aria-hidden className="h-12 rounded-xl bg-muted/40" />}
      {available && offer && (
        <RoomProducts quiet={!chargeFirst && !!free && !spent} roomId={roomId} model={model} cost={cost} output={{ outputMultiplier, thinkingEffort }} wallet={wallet} offer={offer}
          expanded={expanded} toggle={() => setExpanded(!expanded)} firstProduct={firstProduct}
          updating={updating} register={register} onLeave={onLeave} refresh={refresh} notice={notice} />
      )}
      {available && expanded && onStore && <Link className={cn(actionClass, "inline-flex items-center self-center text-xs")} href="/store?from=chat" onNavigate={onStore}>상점 전체 보기</Link>}
      {chargeFirst && offer && freeButton}
      {spent && (visit ? <ReturnAction roomId={roomId} pinned={resumePinned} visit={visit} /> : <div aria-hidden className="h-12 rounded-xl bg-muted/40" />)}
      {offer?.reviewStore && <Link href="/store" className={actionClass}>상점에서 토스 테스트 결제하기</Link>}
      {offer && canPay && !offer.reviewStore && !available && <p className="text-xs text-muted-foreground">지금은 충전할 수 없어요.</p>}
      {error && <button type="button" className={actionClass} onClick={refresh}>다시 불러오기</button>}
      {offer?.needsVerify && freeKind !== "verify" && !(available && offer.verifyGift) && (
        <Link href="/settings/account" target="_blank" rel="noreferrer" className={cn(actionClass, "inline-flex items-center text-xs")}>이메일 인증하고 출석·쿠폰 받기<span className="sr-only"> (새 탭)</span></Link>
      )}
      <div className="flex flex-wrap items-center justify-center gap-x-4 text-xs empty:hidden">
        {extra > 0 && baseTotal <= spendable && (
          <button type="button" className={actionClass} onClick={onBaseLength}>기본 길이로 · 1회 {points(baseTotal)}</button>
        )}
        {cheaper && (
          <button type="button" className={actionClass} onClick={() => onModel(cheaper.id)}>
            {cheaper.name} · {freeRepliesFor(wallet, cheaper.id) > 0 ? `무료 ${freeRepliesFor(wallet, cheaper.id)}회` : `1회 ${points(priceOf(cheaper))}`}
          </button>
        )}
        {offer && !offer.needsVerify && !offer.checked && freeKind !== "attend" && (
          <button type="button" className={actionClass} disabled={updating} onClick={checkIn}>출석하기 · {rewardLabel(wallet)}</button>
        )}
      </div>
      {spent && visit && !visit.rated && <TalkOpinion roomId={roomId} />}
    </section>
  );
}

/** 출석으로 받는 것. 무료 횟수를 운영하지 않으면 출석 보상만 적는다. */
const rewardLabel = (wallet: RoomBalance) => `${wallet.freeReply ? `무료 ${wallet.freeReply.limit}회 ` : ""}+${points(CHECKIN_REWARD)}`;

/** 결제 없이 지금 이어갈 버튼 하나. 충전 상품보다 먼저 보여 주고, 충전이 먼저인 회원에게는 그 아래에 조용히 둔다(quiet). */
function FreeWay({ way, quiet, wallet, updating, onUse, onAttend }: {
  quiet: boolean; way: NonNullable<ReturnType<typeof freeWay>>; wallet: RoomBalance; updating: boolean; onUse: () => void; onAttend: () => void;
}) {
  const free = wallet.freeReply;
  const variant = quiet ? "outline" : "default";
  const button = cn(splitClass, !quiet && "bg-primary text-primary-foreground hover:bg-primary/90");
  const gain = "text-[13px] font-medium opacity-85";
  // 모델과 답변 길이가 바뀌는 버튼이므로 무엇으로 바뀌는지 값과 함께 적는다.
  if (way.kind === "use" && free) return (
    <Button type="button" variant={variant} className={button} onClick={onUse}>
      무료로 이어가기<span className={gain}>{free.name}{way.reset && " · 기본 길이"} · {free.left}회</span>
    </Button>
  );
  if (way.kind === "attend") return (
    <Button type="button" variant={variant} className={button} disabled={updating} onClick={onAttend}>
      출석하고 이어가기<span className={gain}>{rewardLabel(wallet)}</span>
    </Button>
  );
  if (way.kind === "verify") return (
    <Link href="/settings/account" target="_blank" rel="noreferrer" className={cn(buttonVariants({ variant }), button)}>
      이메일 인증하고 이어가기<span className={gain}>{rewardLabel(wallet)}</span><span className="sr-only"> (새 탭)</span>
    </Link>
  );
  return null;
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
    if (!preview) return null;
    const shared = { preview, test: offer.test, disabled: updating, onRegister: register };
    return store || inDialog ? <ChargeOffer newTab surface={store ? "store" : "room"} inDialog={inDialog} {...shared} /> : <CouponLine {...shared} />;
  };

  const productButton = (product: ChargeProduct, primary: boolean, first = false) => {
    const choice = giftChoice(product, offer.gift, offer.rate, offer.products, cost.total, wallet.spendable);
    const { total, step, bonus } = chargeQuote(product, null, offer.rate);
    const validity = paidPointValidity(offer.day);
    const details = [
      offer.test ? `테스트 지급 ${points(product.amount)} · 실제 청구 없음` : `충전 ${points(product.amount)} · ${validity.short}, 요청 시 연장 가능`,
      ...(!choice && bonus ? [`보너스 ${points(bonus)}${step ? `(예상 스텝업 ${number(step)} 포함)` : ""} · 유효기간 없음, 환불 불가`] : []),
      `${choice ? "" : `답변 ${counts(total)}${wallet.spendable > 0 ? `(잔액 ${points(wallet.spendable)} 포함)` : ""} · `}${model.name} 1회 ${points(cost.total)}`,
      "장면 이미지·음성은 따로 차감돼요",
      "쓰지 않은 충전분은 7일 안에 청약철회할 수 있어요",
    ];
    const button = (
      <PurchaseButton key={product.id} provider={offer.provider} storeTest={store ? offer.test : undefined} emphasis={primary}
        className={choice ? "min-w-26 shrink-0 text-[13px]" : splitClass} gift={choice}
        item={{ kind: "charge", productId: product.id, price: product.price, title: `${points(choice ? product.amount : total)} 단건 충전`, details }}
        room={{
          request: { roomId, modelId: model.id, ...output, fixed: cost.total, spendable: wallet.spendable, revision: offer.revision },
          notice: <div className="grid min-w-0 gap-2">
            {!offer.gift && coupon(product, true)}
            {notice}
            <p className="break-keep text-xs leading-relaxed text-muted-foreground">
              {offer.provider === "mock"
                ? "쓰던 글은 그대로 남아요."
                : "결제하면 이 방으로 돌아올 수 있게 주문에 방을 연결해요. 쓰던 글은 이 탭에 45분 동안 암호화해 둬요."}
            </p>
          </div>,
          test: offer.test, updating, onLeave, refresh,
        }}>
        {choice || store || !first ? <>{number(product.price)}원 {offer.test ? "테스트 " : ""}충전{!choice && <span>{counts(total)}</span>}</>
          : <>충전하고 이어가기<span className="text-[13px] font-medium opacity-90">{offer.test && "테스트 "}{number(product.price)}원 · {counts(total)}</span></>}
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
      <div ref={firstProduct}>{productButton(offer.products[0], !quiet, true)}</div>
      {expanded && offer.products.slice(1).map(p => productButton(p, false))}
      {toggle && offer.products.length > 1 && <button type="button" aria-expanded={expanded} onClick={toggle}
        className="inline-flex min-h-9 items-center gap-1 justify-self-center px-3 text-xs font-medium text-muted-foreground">
        {expanded ? "접기" : "다른 금액"}<ChevronDown className={cn("size-3.5", expanded && "rotate-180")} aria-hidden />
      </button>}
    </div>
  );
}
