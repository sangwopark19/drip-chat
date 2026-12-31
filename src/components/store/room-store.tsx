"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { createContext, useCallback, useContext, useEffect, useRef, useState, useSyncExternalStore, useTransition, type ReactNode } from "react";
import { ArrowLeft } from "lucide-react";
import { Button } from "@/components/ui/button";
import { getStoreRoomQuote, registerRoomGift } from "@/lib/actions/room-wallet";
import { POINT_NAME } from "@/lib/config";
import { trackEvent } from "@/lib/analytics/track";
import { saveCheckoutReading } from "@/components/chat/checkout-reading";
import { RoomProducts } from "@/components/chat/room-charge";
import { roomReadings } from "@/components/chat/room-reading";
import { storeVisit, type StoreVisit } from "@/components/chat/store-visit";
import { registerOffer } from "./charge-offer";

type Quote = NonNullable<Awaited<ReturnType<typeof getStoreRoomQuote>>>;
type Active = { visit: StoreVisit; quote: Quote; updating: boolean; refresh: () => void; register: () => void };
const Context = createContext<Active | "loading" | null>(null);
const serverSnapshot = () => null;

/** 일반 상점에서는 마운트하지 않는다. from=chat만 복사해도 다른 탭에서 방을 조회할 수 없다. */
export function RoomStore({ userId, children }: { userId: string; children: ReactNode }) {
  const visit = useSyncExternalStore(storeVisit.subscribe, storeVisit.snapshot, serverSnapshot);
  const router = useRouter();
  const [result, setResult] = useState<{ visit: StoreVisit | null; quote: Quote | null } | null>(null);
  const [pending, start] = useTransition();
  const latest = useRef<symbol | null>(null);

  const load = useCallback(async () => {
    const id = Symbol();
    latest.current = id;
    const quote = visit && storeVisit.available(visit, userId)
      ? await getStoreRoomQuote(visit.roomId, visit.modelId, visit.output).catch(() => null) : null;
    if (latest.current !== id || storeVisit.snapshot() !== visit) return;
    setResult({ visit, quote: visit && storeVisit.available(visit, userId) ? quote : null });
  }, [userId, visit]);
  const refresh = useCallback(() => start(load), [load]);
  const active = result && result.visit === visit && (!visit || visit.userId === userId) ? result : null;
  const quote = active?.quote;

  useEffect(() => {
    let mounted = true;
    queueMicrotask(() => { if (mounted) refresh(); });
    const visible = () => { if (document.visibilityState === "visible") refresh(); };
    const restored = (event: PageTransitionEvent) => { if (event.persisted) visible(); };
    window.addEventListener("pageshow", restored);
    document.addEventListener("visibilitychange", visible);
    return () => {
      mounted = false;
      latest.current = null;
      window.removeEventListener("pageshow", restored);
      document.removeEventListener("visibilitychange", visible);
    };
  }, [refresh]);

  useEffect(() => {
    if (!visit || !quote) return;
    const { offer, balance } = quote;
    const deadline = Math.min(visit.expires, balance.refreshAt,
      (offer.gift ?? offer.eligible ?? offer.verifyGift)?.endsAt?.getTime() ?? Infinity);
    const timer = setTimeout(() => {
      if (!storeVisit.available(visit, userId)) storeVisit.end(visit);
      else refresh();
    }, Math.max(100, deadline - Date.now() + 100));
    return () => clearTimeout(timer);
  }, [visit, quote, userId, refresh]);

  useEffect(() => {
    if (visit && (!storeVisit.available(visit, userId) || (active && !quote))) storeVisit.end(visit);
  }, [active, visit, userId, quote]);

  const reported = useRef<StoreVisit | null>(null);
  useEffect(() => {
    if (!visit || !quote || reported.current === visit) return;
    reported.current = visit;
    trackEvent("store_room_ready", { test: quote.offer.test });
  }, [quote, visit]);

  const register = () => start(async () => {
    if (!visit || !quote?.offer.eligible || !storeVisit.available(visit, userId)) return;
    await registerOffer("store", quote.offer.test, () => registerRoomGift(visit.roomId));
    await load();
  });
  return (
    <Context.Provider value={!active ? "loading" : visit && quote ? { visit, quote, updating: pending, register, refresh } : null}>
      {/* 돌아가는 길만 맨 위에 더하고, 그 아래는 일반 상점과 같은 순서로 둔다. 확인하는 동안에도 같은 높이를 잡아 상품이 밀리지 않게 한다. */}
      {visit && quote ? (
        <div className="-mt-1 flex min-h-11 flex-wrap items-center justify-between gap-x-3">
          <Button type="button" size="lg" variant="secondary" className="px-4" onClick={() => {
            if (!storeVisit.available(visit, userId)) return refresh();
            trackEvent("store_room_back", { test: quote.offer.test });
            router.push("/chat/" + visit.roomId);
          }}><ArrowLeft aria-hidden />원래 대화방으로</Button>
          <Link href="/store" onNavigate={() => storeVisit.end(visit)} className="inline-flex min-h-11 items-center text-sub text-muted-foreground underline underline-offset-4">일반 상점으로 보기</Link>
        </div>
      ) : <p className="-mt-1 flex min-h-11 items-center text-sub text-muted-foreground" role="status">
        {active ? "대화방을 연결할 수 없어 일반 상점을 표시해요." : "대화방과 현재 잔액을 확인하고 있어요."}
      </p>}
      {children}
    </Context.Provider>
  );
}

export function StoreProducts({ notice, children }: { notice: ReactNode; children: ReactNode }) {
  const active = useContext(Context);
  if (!active) return children;
  if (active === "loading") return <div aria-hidden className="min-h-96" />;
  const { quote, visit, refresh, register, updating } = active;
  async function save(slot: string) {
    if (!storeVisit.available(visit, visit.userId)) return false;
    const reading = roomReadings.peek(visit.roomId);
    if (!reading) return false;
    try {
      await saveCheckoutReading(visit.readingKey, slot, reading);
      return true;
    } catch { return !reading.draft && !reading.rejected; }
  }
  return (
    <div className="grid gap-3">
      <p className="break-keep text-sub text-muted-foreground">
        {quote.model.name} 1회 {quote.cost.total.toLocaleString("ko-KR")}{POINT_NAME} 기준 · 잔액 {quote.balance.spendable.toLocaleString("ko-KR")}{POINT_NAME} 포함
      </p>
      <RoomProducts store roomId={visit.roomId} model={quote.model} wallet={quote.balance}
        offer={quote.offer} cost={quote.cost} output={visit.output} notice={notice} updating={updating}
        onLeave={save} refresh={refresh} register={register} />
    </div>
  );
}
