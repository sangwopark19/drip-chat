"use client";

import { useEffect, useRef } from "react";
import { trackEvent } from "@/lib/analytics/track";

/** 주소를 불러온 것과 구분해, 보이는 탭에서 카드의 절반 이상이 노출된 경우만 한 번 센다. */
export function AdHomeView() {
  const marker = useRef<HTMLSpanElement>(null);
  const sent = useRef(false);
  useEffect(() => {
    const card = marker.current?.parentElement;
    if (!card || sent.current || !("IntersectionObserver" in window)) return;
    let inView = false;
    function report() {
      if (inView && document.visibilityState === "visible" && !sent.current) {
        sent.current = true;
        trackEvent("ad_home_view");
        observer.disconnect();
      }
    }
    const observer = new IntersectionObserver(([entry]) => {
      inView = entry.intersectionRatio >= 0.5;
      report();
    }, { threshold: 0.5 });
    observer.observe(card);
    document.addEventListener("visibilitychange", report);
    return () => {
      document.removeEventListener("visibilitychange", report);
      observer.disconnect();
    };
  }, []);
  return <span hidden ref={marker} />;
}
