"use client";

import Link from "next/link";
import { Cookie } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { readLocalFlag, useLocalFlag, writeLocalFlag } from "./local-flag";

export const COOKIE_CONSENT_KEY = "drip.cookieConsent";

export type CookieConsentChoice = "essential" | "all";

/** 저장된 쿠키 동의. 분석 도구를 붙일 때 "all"일 때만 켠다. */
export function getCookieConsent(): CookieConsentChoice | null {
  const raw = readLocalFlag(COOKIE_CONSENT_KEY);
  if (!raw) return null;
  try {
    const choice = (JSON.parse(raw) as { choice?: unknown }).choice;
    return choice === "all" || choice === "essential" ? choice : null;
  } catch {
    return null;
  }
}

/** 하단 쿠키 동의 배너. 한 번 고르면 다시 나타나지 않는다. */
export function CookieConsent({ className }: { className?: string }) {
  const stored = useLocalFlag(COOKIE_CONSENT_KEY);
  if (stored !== null) return null; // 저장됨 또는 서버 렌더 중

  const choose = (choice: CookieConsentChoice) =>
    writeLocalFlag(COOKIE_CONSENT_KEY, JSON.stringify({ choice, at: new Date().toISOString() }));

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
          로그인 유지와 설정 저장에 꼭 필요한 쿠키를 써요. 서비스 개선용 쿠키는 동의한 경우에만 써요.{" "}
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
          onClick={() => choose("essential")}
        >
          필수만 허용
        </Button>
        <Button
          type="button"
          size="sm"
          className="bg-brand h-8 flex-1 rounded-lg text-white sm:flex-none"
          onClick={() => choose("all")}
        >
          모두 허용
        </Button>
      </div>
    </div>
  );
}
