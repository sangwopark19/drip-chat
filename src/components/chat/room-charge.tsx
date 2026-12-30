"use client";

import { useCallback, useEffect, useRef, useState, useTransition, type ReactNode, type Ref } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ChevronDown, ChevronRight, X } from "lucide-react";
import { toast } from "sonner";
import { paidPointValidity } from "@/components/legal/policies/paid-validity";
import { ChargeFeedback } from "@/components/store/charge-feedback";
import { ChargeOffer, CouponLine, registerOffer } from "@/components/store/charge-offer";
import { couponPreview, giftChoice } from "@/components/store/charge-preview";
import { GiftAmount } from "@/components/store/gift-ticket";
import { won } from "@/components/store/format";
import { PRODUCT_BUTTON, ProductAmount, ProductRow } from "@/components/store/product-row";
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
const actionClass = "min-h-11 cursor-pointer font-medium text-primary underline-offset-4 hover:underline disabled:opacity-50";
/** 왼쪽에 할 일, 오른쪽에 값과 받는 것을 적는 한 줄 버튼 */
const splitClass = "h-auto min-h-12 w-full flex-wrap justify-between gap-x-3 gap-y-0 whitespace-normal break-keep px-5 py-2 text-left text-sm font-semibold tabular-nums";
/** '다른 방법' 안의 한 줄. 테두리 없이 글과 값만 둔다 */
const optionClass = "flex h-auto min-h-11 w-full cursor-pointer items-center justify-between gap-3 rounded-full border-0 bg-transparent px-3 py-2 text-left text-sm font-medium whitespace-normal break-keep tabular-nums shadow-none hover:bg-muted disabled:opacity-50 dark:bg-transparent dark:hover:bg-muted";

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

/**
 * 대화 본문 끝의 일반 항목이다. 얼마가 모자라고 무엇을 하면 이어지는지 한 줄로 말하고, 주 버튼 하나와 보조 하나만 둔다.
 * 오늘 받을 무료(무료 답변·출석)가 있으면 그것이, 없으면 충전이 주 버튼이다. 결제한 적이 있는 회원에게는 충전이 먼저다.
 * 나머지는 '다른 방법' 안에 있다.
 * 실제 구매를 선택한 뒤에만 결제 동의를 연다.
 */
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
      toast.success(`출석으로 ${points(result.data.reward)}을 받았어요. ${EVENT_BONUS_DAYS}일 안에 써 주세요.`, { position: "top-center" });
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
  const blocked = left === 0 || !!insufficient;
  // 다음 답변을 못 받으면 무료로 이어갈 방법을 찾는다. 한두 번 남았을 때는 아직 받지 않은 출석만 권한다.
  const way = blocked ? freeWay(wallet, freeModel ? costOf(freeModel) : null, spendable)
    : wallet.attendance === "ready" && !wallet.attendByChat ? { kind: "attend" as const } : null;
  // 오늘 혜택을 다 쓴 카드. 남은 시간을 보여 주고, 충전이 주 버튼, 다시 오게 하는 버튼이 보조가 된다.
  const spent = way?.kind === "tomorrow";
  const free = spent ? null : way;
  const freeKind = way?.kind;
  // 결제한 적 있는 회원에게는 충전 상품이 먼저다. 상품을 불러오는 동안 순서가 뒤바뀌지 않게 무료 방법도 함께 기다린다.
  const chargeFirst = wallet.paidBefore && canPay && (offer ? offer.products.length > 0 : !error);
  const freeShown = !blocked || (chargeFirst && !offer) ? undefined : freeKind;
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

  const visit = useReturnVisit(spent && !later);
  const waiting = canPay && !offer && !error;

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
  /** 값을 낮춰 지금 잔액으로 이어가는 방법 */
  const savers = [
    extra > 0 && baseTotal <= spendable && { key: "length", label: "기본 길이로", gain: `1회 ${points(baseTotal)}`, run: onBaseLength },
    cheaper && { key: "model", label: `${cheaper.name}로 바꾸기`, run: () => onModel(cheaper.id),
      gain: freeRepliesFor(wallet, cheaper.id) > 0 ? `무료 ${freeRepliesFor(wallet, cheaper.id)}회` : `1회 ${points(priceOf(cheaper))}` },
  ].filter(x => !!x);
  // 무료도 충전도 없는 방(내 작품, 보너스 전용)에서는 값을 낮추는 방법이 주 버튼이 된다.
  const saver = !free && !available && !waiting ? savers.shift() : undefined;
  const attendable = offer && !offer.needsVerify && !offer.checked && freeKind !== "attend";
  const verifiable = offer?.needsVerify && freeKind !== "verify" && !(available && offer.verifyGift);
  const more = savers.length > 0 || attendable || verifiable || (available && offer.products.length > 1);

  // 출석 보상을 받아도 이번 값에 못 미치면 출석으로 이어진다고 말하지 않는다.
  const enough = !!(freeModel && wallet.freeReply?.limit) || spendable + CHECKIN_REWARD >= cost.total;
  const next = chargeFirst ? "충전하면 이어져요."
    : free?.kind === "use" ? "무료 답변으로 이어져요."
    : free?.kind === "attend" && enough ? "출석하면 이어져요."
      : free?.kind === "verify" && enough ? "이메일을 인증하면 이어져요."
        : available || waiting ? "충전하면 이어져요."
          : saver ? "값을 낮추면 이어져요." : "";
  const status = left === 0
    ? <><b className="inline-block font-bold">{points(cost.total - spendable)}이 모자라{insufficient ? " 보내지 못했어요." : "요."}</b> <span className="inline-block">{next}</span></>
    // 이 화면의 계산으로는 보낼 수 있는데 서버가 거절했을 때는 그 이유를 그대로 보여 준다.
    : insufficient || (
      <>
        <b className="font-bold">{freeLeft > 0 ? `오늘 무료 ${freeLeft}회 남았어요` : left === null ? "잔액을 확인해 주세요" : `약 ${number(left)}회 남았어요`}</b>
        <span className="text-muted-foreground"> · 1회 {points(cost.total)}</span>
      </>
    );
  const placeholder = <div aria-hidden className="h-12 rounded-full bg-muted/40" />;
  const freeButton = free && <FreeWay way={free} quiet={chargeFirst} wallet={wallet} updating={updating} onUse={continueFree} onAttend={checkIn} />;
  const product = { roomId, model, cost, output: { outputMultiplier, thinkingEffort }, wallet, updating, register, onLeave, refresh, notice };
  return <>
    <section aria-label="이 방에서 이어가기" className="relative mx-auto flex w-full max-w-md shrink-0 flex-col gap-2 rounded-card border bg-card p-4 text-sub">
      <button type="button" aria-label="나중에" onClick={postpone}
        className="absolute top-1 right-1 grid size-11 place-items-center rounded-full text-muted-foreground hover:bg-muted"><X className="size-4" aria-hidden /></button>
      <div className="pr-9 pb-1 break-keep">
        <p role={insufficient ? "alert" : "status"} className="text-body tabular-nums">{status}</p>
        {spent && <NextFree wallet={wallet} />}
        {bonusOnly && <p className="text-muted-foreground">보너스 {POINT_NAME}으로만 대화하는 작품이에요</p>}
      </div>
      {!chargeFirst && freeButton}
      {saver && <Button type="button" className={splitClass} onClick={saver.run}>{saver.label}<span className={gainClass}>{saver.gain}</span></Button>}
      {waiting && placeholder}
      {available && offer && <RoomProducts {...product} offer={offer} quiet={!chargeFirst && !!free} firstProduct={firstProduct} />}
      {chargeFirst && free && (offer ? freeButton : placeholder)}
      {spent && (visit ? <ReturnAction roomId={roomId} pinned={resumePinned} visit={visit} /> : placeholder)}
      {offer?.reviewStore && <Link href="/store" className={cn(actionClass, "inline-flex items-center self-center")}>상점에서 토스 테스트 결제하기</Link>}
      {offer && canPay && !offer.reviewStore && !available && <p className="text-label text-muted-foreground">지금은 충전할 수 없어요.</p>}
      {error && <button type="button" className={actionClass} onClick={refresh}>다시 불러오기</button>}
      {more && (
        <button type="button" aria-expanded={expanded} onClick={() => setExpanded(!expanded)}
          className="-mb-2 inline-flex min-h-11 items-center gap-1 self-center px-4 font-medium text-muted-foreground hover:text-foreground">
          {expanded ? "접기" : "다른 방법"}<ChevronDown className={cn("size-3.5", expanded && "rotate-180")} aria-hidden />
        </button>
      )}
      {more && expanded && (
        <div className="flex flex-col border-t pt-2 tabular-nums">
          {savers.map(x => <button type="button" key={x.key} className={optionClass} onClick={x.run}>{x.label}<span className={gainClass}>{x.gain}</span></button>)}
          {attendable && <button type="button" className={optionClass} disabled={updating} onClick={checkIn}>출석하기<span className={gainClass}>{rewardLabel(wallet)}</span></button>}
          {verifiable && <Link href="/settings/account" target="_blank" rel="noreferrer" className={optionClass}>이메일 인증하고 출석·쿠폰 받기<span className="sr-only"> (새 탭)</span></Link>}
          {available && offer && <RoomProducts {...product} offer={offer} rest />}
          {available && onStore && <Link className={optionClass} href="/store?from=chat" onNavigate={onStore}>상점 전체 보기<ChevronRight aria-hidden className="size-4 text-muted-foreground" /></Link>}
        </div>
      )}
    </section>
    {spent && visit && !visit.rated && <TalkOpinion roomId={roomId} />}
  </>;
}

/** 출석으로 받는 것. 무료 횟수를 운영하지 않으면 출석 보상만 적는다. */
const rewardLabel = (wallet: RoomBalance) => `${wallet.freeReply ? `무료 ${wallet.freeReply.limit}회 ` : ""}+${points(CHECKIN_REWARD)}`;

const gainClass = "text-sub font-medium opacity-85";

/** 결제 없이 지금 이어갈 버튼 하나. 카드의 주 버튼이고, 충전이 먼저인 회원에게는 그 아래 보조 버튼이 된다(quiet). */
function FreeWay({ way, quiet, wallet, updating, onUse, onAttend }: {
  quiet: boolean; way: NonNullable<ReturnType<typeof freeWay>>; wallet: RoomBalance; updating: boolean; onUse: () => void; onAttend: () => void;
}) {
  const free = wallet.freeReply;
  const variant = quiet ? "outline" : "default";
  // 모델과 답변 길이가 바뀌는 버튼이므로 무엇으로 바뀌는지 값과 함께 적는다.
  if (way.kind === "use" && free) return (
    <Button type="button" variant={variant} className={splitClass} onClick={onUse}>
      무료로 이어가기<span className={gainClass}>{free.name}{way.reset && " · 기본 길이"} · {free.left}회</span>
    </Button>
  );
  if (way.kind === "attend") return (
    <Button type="button" variant={variant} className={splitClass} disabled={updating} onClick={onAttend}>
      출석하고 이어가기<span className={gainClass}>{rewardLabel(wallet)}</span>
    </Button>
  );
  if (way.kind === "verify") return (
    <Link href="/settings/account" target="_blank" rel="noreferrer" className={cn(buttonVariants({ variant }), splitClass)}>
      이메일 인증하고 이어가기<span className={gainClass}>{rewardLabel(wallet)}</span><span className="sr-only"> (새 탭)</span>
    </Link>
  );
  return null;
}

/**
 * 이 방에서 연 상점과 대화방이 같은 상품·쿠폰 계산과 결제 확인 절차를 사용한다.
 * 상점(store)에서는 상품을 모두, 대화방에서는 첫 상품 하나를 보이고 나머지는 '다른 방법' 안에서 rest로 보인다.
 */
export function RoomProducts({ roomId, model, cost, output, wallet, offer, rest = false, firstProduct,
  updating, register, onLeave, refresh, notice, store = false, quiet = false }: Pick<Props, "roomId" | "wallet" | "onLeave" | "notice"> & {
  model: Pick<ChatModelInfo, "id" | "name">;
  cost: Pick<CostBreakdown, "total">;
  /** 이 기기에서 고른 답변 길이·생각 (주문할 때 서버가 같은 1회 값을 다시 계산한다) */
  output?: RoomOutput;
  offer: RoomOffer;
  rest?: boolean;
  firstProduct?: Ref<HTMLDivElement>;
  updating: boolean;
  register: () => void;
  refresh: () => void;
  store?: boolean;
  /** 무료로 이어갈 버튼을 앞세울 때 충전 버튼은 강조하지 않는다 */
  quiet?: boolean;
}) {
  const counts = (added: number) => `약 ${number(repliesLeft(wallet.spendable + added, cost.total) ?? 0)}회`;
  const coupon = (product: ChargeProduct, inDialog = false, gain?: string) => {
    const gift = offer.gift ?? offer.eligible ?? offer.verifyGift;
    if (!gift) return null;
    const state = offer.gift ? "registered" : offer.needsVerify ? "verify" : "eligible";
    const preview = couponPreview(gift, state, product, wallet.spendable, cost.total);
    if (!preview) return null;
    const shared = { preview, test: offer.test, disabled: updating, onRegister: register };
    return store || inDialog ? <ChargeOffer newTab surface={store ? "store" : "room"} inDialog={inDialog} {...shared} /> : <CouponLine {...shared} gain={gain} />;
  };

  /** 쿠폰 안내에 드는 예시 상품 */
  const example = offer.products.find(p => p.price === 10_000 && !offer.gift?.products)
    ?? offer.products.findLast(p => offer.gift?.products?.includes(p.id)) ?? offer.products[0];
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
        className={store ? PRODUCT_BUTTON : first ? splitClass : choice ? "min-w-26 shrink-0 text-sub" : optionClass} gift={choice}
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
        {store ? <>{offer.test && "테스트 "}{won(product.price)} 충전</> : first ? <>충전하고 이어가기<span className={gainClass}>{offer.test && "테스트 "}{number(product.price)}원 · {(choice?.auto && choice.use.count) || counts(total)}</span></>
          : <>{number(product.price)}원 {offer.test ? "테스트 " : ""}충전{!choice && <span className={gainClass}>{counts(total)}</span>}</>}
      </PurchaseButton>
    );
    const amount = choice && <>
      <GiftAmount base={choice.base} total={choice.use.total} extra={choice.use.extra} count={choice.use.count} when={choice.auto ? undefined : "쿠폰 쓰면"}
        className={choice.theme === "christmas" ? "text-[#8f1730] dark:text-[#ffb3bf]" : "text-primary"} />
      {!choice.auto && <p className="text-xs break-keep text-muted-foreground">아껴두면 {points(choice.keep.total)}{choice.keep.count && ` · ${choice.keep.count}`}</p>}
    </>;
    // 상점에서는 일반 상점과 같은 상품 줄을 쓴다. 횟수에는 지금 잔액이 들어 있다.
    if (store) return (
      <ProductRow key={product.id} recommended={primary} action={button}>
        {amount || <ProductAmount count={repliesLeft(wallet.spendable + total, cost.total)} total={total} bonus={bonus} step={step} />}
      </ProductRow>
    );
    return choice && !first ? (
      <div key={product.id} className="flex items-center gap-2 border-t pt-2">
        <div className="min-w-0 flex-1">{amount}</div>
        {button}
      </div>
    ) : button;
  };

  if (store) return (
    <div className="flex min-w-0 flex-col gap-2">
      {coupon(example)}
      <ul className="flex flex-col gap-2">{offer.products.map((p, i) => productButton(p, i === 0))}</ul>
    </div>
  );
  if (rest) return <>{offer.products.slice(1).map(p => productButton(p, false))}</>;
  // 쿠폰은 충전 버튼 바로 아래 한 줄로 알린다. 아직 받지 않았으면 여기서 받고, 받아 둔 것을 쓸지는 결제 확인 창에서 고른다.
  const held = giftChoice(offer.products[0], offer.gift, offer.rate, offer.products, cost.total, wallet.spendable);
  return (
    <div className="grid min-w-0 gap-1.5">
      <div ref={firstProduct}>{productButton(offer.products[0], !quiet, true)}</div>
      {coupon(example, false, held ? held.auto ? `${number(held.base)} → ${points(held.use.total)}` : `쓰면 ${points(held.use.total)}` : undefined)}
    </div>
  );
}
