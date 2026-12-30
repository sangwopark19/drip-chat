"use client";

import { useState, useSyncExternalStore } from "react";
import { ChevronDown } from "lucide-react";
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
      {done ? <p role="status" className="text-muted-foreground">고마워요</p>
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
      <summary className="mx-auto flex min-h-11 w-fit cursor-pointer list-none items-center gap-1 px-3 text-muted-foreground [&::-webkit-details-marker]:hidden">왜 미뤘어요?<ChevronDown aria-hidden className="size-3.5" /></summary>
      <div className="mt-1 flex flex-wrap justify-center gap-2">
        {Object.entries({
          price: "비싸요", method: "결제 수단이 없어요", coupon: "혜택이 헷갈려요",
          free: "무료로 할래요", break: "쉬고 싶어요",
        }).map(([reason, label]) => (
          <button type="button" key={reason} className="min-h-11 rounded-full border px-3.5 hover:bg-accent"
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
