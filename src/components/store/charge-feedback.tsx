"use client";

import { useState, useSyncExternalStore } from "react";
import { CONSENT_CHANGE_EVENT } from "@/lib/analytics/shared";
import { trackEvent } from "@/lib/analytics/track";

function subscribe(change: () => void) {
  window.addEventListener(CONSENT_CHANGE_EVENT, change);
  window.addEventListener("storage", change);
  return () => {
    window.removeEventListener(CONSENT_CHANGE_EVENT, change);
    window.removeEventListener("storage", change);
  };
}
const allowed = () => !!window.__dripAnalytics?.visit?.();

export function StoreFeedback({ test }: { test: boolean }) {
  const [done, setDone] = useState(false);
  return (
    <div className="text-center text-xs">
      {done ? <p role="status">의견을 남겨 주셔서 고마워요.</p>
        : <ChargeFeedback surface="store" test={test} onDone={() => setDone(true)} />}
    </div>
  );
}

export function ChargeFeedback({ surface, test, onDone }: {
  surface: "room" | "store"; test: boolean; onDone: () => void;
}) {
  const enabled = useSyncExternalStore(subscribe, allowed, () => false);
  if (!enabled) return null;
  return (
    <details data-track-mask className="mx-auto max-w-sm">
      <summary className="cursor-pointer py-2 text-muted-foreground">충전을 미룬 이유 알려주기 (선택)</summary>
      <p className="text-muted-foreground">선택한 항목만 방문 분석에 보내요.</p>
      <div className="mt-2 flex flex-wrap justify-center gap-2">
        {Object.entries({
          price: "가격이 부담돼요", method: "원하는 결제 수단이 없어요", coupon: "혜택이 헷갈려요",
          free: "무료로만 이용하고 싶어요", break: "지금은 쉬고 싶어요",
        }).map(([reason, label]) => (
          <button type="button" key={reason} className="min-h-10 rounded-xl border px-3 hover:bg-accent"
            onClick={() => {
              if (!allowed()) return;
              trackEvent(`${surface}_defer_reason`, { reason, test });
              onDone();
            }}>{label}</button>
        ))}
      </div>
    </details>
  );
}
