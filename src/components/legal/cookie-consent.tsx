"use client";

import Link from "next/link";
import { Cookie } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  CONSENT_CHANGE_EVENT,
  COOKIE_CONSENT_KEY,
  COOKIE_CONSENT_VERSION,
  type CookieConsentChoice,
  parseCookieConsent,
} from "@/lib/analytics/shared";
import { cn } from "@/lib/utils";
import { readLocalFlag, useLocalFlag, writeLocalFlag } from "./local-flag";

export { COOKIE_CONSENT_KEY, type CookieConsentChoice };

/** 저장된 쿠키 동의. 방문 분석(lib/analytics/tracker.ts)은 "all"일 때만 방문자를 이어 본다. */
export function getCookieConsent(): CookieConsentChoice | null {
  return parseCookieConsent(readLocalFlag(COOKIE_CONSENT_KEY));
}

export function saveCookieConsent(choice: CookieConsentChoice) {
  writeLocalFlag(COOKIE_CONSENT_KEY, JSON.stringify({ choice, v: COOKIE_CONSENT_VERSION, at: new Date().toISOString() }));
  window.dispatchEvent(new Event(CONSENT_CHANGE_EVENT));
}

/** 하단 쿠키 동의 배너. 한 번 고르면 다시 나타나지 않는다(동의 문구가 바뀌어 다시 물어야 할 때만 다시 나타난다). */
export function CookieConsent({ className }: { className?: string }) {
  const stored = useLocalFlag(COOKIE_CONSENT_KEY);
  if (stored === "pending" || parseCookieConsent(stored) !== null) return null; // 서버 렌더 중 또는 이미 고름

  return (
    <div
      role="region"
      aria-label="쿠키 사용 안내"
      className={cn(
        "fixed inset-x-3 bottom-3 z-50 mx-auto flex max-w-xl flex-col gap-3 rounded-2xl border border-border/80 bg-card/95 p-4 shadow-2xl shadow-black/40 backdrop-blur sm:bottom-5 sm:flex-row sm:items-center",
        className,
      )}
    >
      <div className="flex min-w-0 flex-1 items-start gap-2.5">
        <Cookie className="mt-0.5 size-4 shrink-0 text-primary" />
        <p className="text-xs leading-relaxed text-muted-foreground">
          로그인 유지와 설정 저장에 꼭 필요한 쿠키를 써요. 어떤 화면을 보고 무엇을 눌렀는지 살피는 방문 분석은 &lsquo;모두 허용&rsquo;을 고른
          경우에만 해요.{" "}
          <Link href="/policy/cookies" className="font-medium text-foreground underline-offset-2 hover:underline">
            쿠키 정책
          </Link>
        </p>
      </div>
      <div className="flex shrink-0 gap-2">
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="h-8 flex-1 rounded-lg sm:flex-none"
          onClick={() => saveCookieConsent("essential")}
        >
          필수만 허용
        </Button>
        <Button
          type="button"
          size="sm"
          className="bg-brand h-8 flex-1 rounded-lg text-white sm:flex-none"
          onClick={() => saveCookieConsent("all")}
        >
          모두 허용
        </Button>
      </div>
    </div>
  );
}

/** 쿠키 정책 페이지의 동의 바꾸기. 언제든 철회할 수 있어야 한다. */
export function CookieSettings() {
  const stored = useLocalFlag(COOKIE_CONSENT_KEY);
  const choice = stored === "pending" ? undefined : parseCookieConsent(stored);
  const label = choice === "all" ? "모두 허용(방문 분석 포함)" : choice === "essential" ? "필수만 허용" : "아직 고르지 않음(필수만 사용 중)";

  return (
    <div className="flex flex-col gap-3 rounded-2xl border border-border/70 bg-card p-4 sm:flex-row sm:items-center">
      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
        <p className="text-sm font-semibold">이 브라우저의 쿠키 동의</p>
        <p className="text-xs text-muted-foreground">{choice === undefined ? "확인하는 중…" : `지금: ${label}`}</p>
      </div>
      <div className="flex shrink-0 gap-2">
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="h-8 rounded-lg"
          disabled={choice === "essential"}
          onClick={() => saveCookieConsent("essential")}
        >
          필수만 허용
        </Button>
        <Button
          type="button"
          size="sm"
          className="bg-brand h-8 rounded-lg text-white"
          disabled={choice === "all"}
          onClick={() => saveCookieConsent("all")}
        >
          모두 허용
        </Button>
      </div>
    </div>
  );
}
