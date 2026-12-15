"use client";

import { useEffect, useRef } from "react";
import { useRouter } from "next/navigation";
import { adHomeRecoveryPath } from "@/lib/ad-home";
import { trackEvent } from "@/lib/analytics/track";

/** 주소창과 서버가 받은 주소가 다른 경우에도 일반 행사·배너 방문에는 개입하지 않는다. */
export function AdHomeRecovery() {
  const router = useRouter();
  const started = useRef(false);
  useEffect(() => {
    const path = adHomeRecoveryPath(window.location.pathname, window.location.search);
    if (!path || started.current) return;
    started.current = true;
    trackEvent("ad_home_recovery");
    router.replace(path);
  }, [router]);
  return null;
}
