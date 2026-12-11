"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { ChevronRight, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { updateMarketingConsent, updateNotificationPref } from "@/lib/actions/account";
import { formatDate } from "@/lib/format";

export type NotificationPrefItem = {
  type: string;
  label: string;
  description: string;
  optional: boolean;
  enabled: boolean;
};

/** 알림 종류별 수신 토글. 꼭 필요한 안내(optional=false)는 끌 수 없다. */
export function NotificationPrefs({ items }: { items: NotificationPrefItem[] }) {
  const [prefs, setPrefs] = useState(() => Object.fromEntries(items.map((i) => [i.type, i.enabled])));
  const [pendingType, setPendingType] = useState<string | null>(null);
  const [, startTransition] = useTransition();

  function change(type: string, enabled: boolean) {
    setPrefs((p) => ({ ...p, [type]: enabled }));
    setPendingType(type);
    startTransition(async () => {
      const result = await updateNotificationPref({
        type: type as Parameters<typeof updateNotificationPref>[0]["type"],
        enabled,
      });
      setPendingType(null);
      if (!result.ok) {
        setPrefs((p) => ({ ...p, [type]: !enabled }));
        return void toast.error(result.error);
      }
    });
  }

  return (
    <ul className="flex flex-col">
      {items.map((item) => (
        <li
          key={item.type}
          className="flex items-center justify-between gap-4 border-b border-border/60 py-3.5 first:pt-0 last:border-b-0 last:pb-0"
        >
          <div className="flex min-w-0 flex-col gap-0.5">
            <Label htmlFor={`pref-${item.type}`} className="text-sm font-medium">
              {item.label}
              {!item.optional && <span className="text-[11px] font-normal text-muted-foreground">(필수)</span>}
              {pendingType === item.type && <Loader2 className="size-3.5 animate-spin text-muted-foreground" />}
            </Label>
            <p className="text-xs leading-relaxed text-muted-foreground">{item.description}</p>
          </div>
          <Switch
            id={`pref-${item.type}`}
            checked={item.optional ? prefs[item.type] : true}
            disabled={!item.optional || pendingType === item.type}
            onCheckedChange={(v) => change(item.type, v)}
          />
        </li>
      ))}
    </ul>
  );
}

type Consent = { marketing: boolean; night: boolean; changedAt: string | null };

/** 광고성 정보 수신 동의(마케팅·야간). 바꿀 때마다 처리 일시를 남긴다. */
export function MarketingConsent({ initial }: { initial: Consent }) {
  const [consent, setConsent] = useState(initial);
  const [pending, startTransition] = useTransition();

  function save(next: { marketing: boolean; night: boolean }) {
    const previous = consent;
    setConsent({ ...consent, ...next, night: next.marketing && next.night });
    startTransition(async () => {
      const result = await updateMarketingConsent(next);
      if (!result.ok) {
        setConsent(previous);
        return void toast.error(result.error);
      }
      setConsent({ ...result.data });
      const day = formatDate(result.data.changedAt);
      const changedMarketing = previous.marketing !== result.data.marketing;
      toast.success(
        changedMarketing
          ? `${day} 이벤트·혜택 정보 수신에 ${result.data.marketing ? "동의" : "거부"}하셨어요`
          : `${day} 야간 혜택 알림 수신에 ${result.data.night ? "동의" : "거부"}하셨어요`,
      );
    });
  }

  return (
    <div className="flex flex-col">
      <div className="flex items-start justify-between gap-4 pb-3.5">
        <div className="flex min-w-0 flex-col gap-0.5">
          <Label htmlFor="consent-marketing" className="text-sm font-medium">
            이벤트·혜택 정보 수신
            {pending && <Loader2 className="size-3.5 animate-spin text-muted-foreground" />}
          </Label>
          <p className="text-xs leading-relaxed text-muted-foreground">할인, 이벤트, 새 기능 소식을 알림과 이메일로 받아요.</p>
          <p className="text-[11px] text-muted-foreground/80">
            {consent.changedAt
              ? `${formatDate(consent.changedAt)} ${consent.marketing ? "동의" : "수신 거부"}`
              : consent.marketing
                ? "가입 시 동의"
                : "동의하지 않음"}
          </p>
        </div>
        <Switch
          id="consent-marketing"
          checked={consent.marketing}
          disabled={pending}
          onCheckedChange={(v) => save({ marketing: v, night: v ? consent.night : false })}
        />
      </div>
      {/* 야간 수신은 이벤트·혜택 수신에 딸린 항목이라 상자 대신 가는 선 아래 한 칸 들여 둔다 */}
      <div className="flex items-start justify-between gap-4 border-t border-border/60 py-3.5 pl-3">
        <div className="flex min-w-0 flex-col gap-0.5">
          <Label htmlFor="consent-night" className="text-sm font-medium">
            야간 혜택 알림 수신
          </Label>
          <p className="text-xs leading-relaxed text-muted-foreground">
            오후 9시부터 다음 날 오전 8시 사이에도 혜택 알림을 받아요. 이벤트·혜택 정보 수신에 동의해야 켤 수 있어요.
          </p>
        </div>
        <Switch
          id="consent-night"
          checked={consent.night}
          disabled={pending || !consent.marketing}
          onCheckedChange={(v) => save({ marketing: consent.marketing, night: v })}
        />
      </div>
      <div className="border-t border-border/60 pt-3.5">
        <Link href="/policy/marketing" className="flex w-fit items-center gap-0.5 text-xs text-muted-foreground hover:text-foreground">
          마케팅 정보 수신 동의 전문 보기 <ChevronRight className="size-3.5" />
        </Link>
      </div>
    </div>
  );
}
