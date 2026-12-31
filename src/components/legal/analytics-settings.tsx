"use client";

import { settingSaved } from "@/components/settings/save";
import { SWITCH_HIT } from "@/components/settings/settings-shell";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import {
  canUseLocalStorage,
  CONSENT_CHANGE_EVENT,
  COOKIE_CONSENT_KEY,
  COOKIE_CONSENT_VERSION,
  type CookieConsentChoice,
  isAnalyticsAllowed,
} from "@/lib/analytics/shared";
import { cn } from "@/lib/utils";
import { useLocalFlag, writeLocalFlag } from "./local-flag";

/*
 * 방문 분석 켜기·끄기. 2026-12-11부터 처음 오는 브라우저는 묻지 않고 켜고(쿠키 배너 없음),
 * 설정 > 방문 분석(/settings/analytics)과 쿠키 정책 페이지 아래에서 끌 수 있다.
 * 값은 브라우저마다 저장한다(lib/analytics/tracker.ts가 읽는다). 저장 형식은 옛 쿠키 동의와 같아서
 * 그 전에 '필수만 허용'을 고른 브라우저는 꺼진 채로 남는다.
 */

function saveAnalyticsChoice(choice: CookieConsentChoice) {
  const raw = JSON.stringify({ choice, v: COOKIE_CONSENT_VERSION, at: new Date().toISOString() });
  writeLocalFlag(COOKIE_CONSENT_KEY, raw);
  // 저장소를 못 쓰는 브라우저(사파리 비공개 모드 등)에서는 저장값이 메모리에만 남으므로 수집기에 값을 함께 넘긴다.
  window.dispatchEvent(new CustomEvent<string>(CONSENT_CHANGE_EVENT, { detail: raw }));
}

export function AnalyticsSettings({ className }: { className?: string }) {
  const stored = useLocalFlag(COOKIE_CONSENT_KEY);
  const pending = stored === "pending";
  // 저장소를 못 쓰는 브라우저는 수집기(lib/analytics/tracker.ts)와 같이 처음부터 꺼진 것으로 보여 준다.
  const allowed = pending ? true : isAnalyticsAllowed(stored, canUseLocalStorage());

  return (
    <div className={cn("flex flex-col gap-3 rounded-card border border-border/70 bg-card p-4", className)}>
      <div className="flex items-start justify-between gap-4">
        <div className="flex min-w-0 flex-col gap-1">
          <Label htmlFor="analytics-allowed" className="text-body font-semibold">
            방문 분석
          </Label>
          <p className="text-sub break-keep text-muted-foreground">
            어떤 경로로 들어와 어떤 화면을 보고 무엇을 눌렀는지 기록해 화면을 고치는 데 써요. 광고를 보고 들어온 방문이 가입·결제로 이어졌는지 광고 사업자(Meta·Google)와 확인하는 데도 써요. 입력한 글과 대화 내용은 담지 않아요.
          </p>
        </div>
        <Switch
          id="analytics-allowed"
          checked={allowed}
          disabled={pending}
          onCheckedChange={(on) => {
            saveAnalyticsChoice(on ? "all" : "essential");
            settingSaved();
          }}
          className={SWITCH_HIT}
        />
      </div>
      <p className="text-sub break-keep text-muted-foreground">
        {pending
          ? "확인하는 중…"
          : allowed
            ? "지금 켜져 있어요. 기기·브라우저마다 따로 저장돼요."
            : "지금 꺼져 있어요. 이 브라우저의 방문자 ID를 지웠고, 누구인지 알 수 없는 페이지 조회 수·머문 시간만 세요."}
      </p>
    </div>
  );
}
