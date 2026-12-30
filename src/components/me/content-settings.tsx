"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { Loader2, ShieldCheck, ShieldAlert } from "lucide-react";
import { toast } from "sonner";
import { updateContentSettings } from "@/app/(main)/me/actions";
import { saveSetting, settingSaved } from "@/components/settings/save";
import { Label } from "@/components/ui/label";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Switch } from "@/components/ui/switch";
import { PAIRING_FILTER_OPTIONS, writePairingCookie, type PairingFilter } from "@/lib/pairing";
import { cn } from "@/lib/utils";

type Settings = { preferredPairing: PairingFilter; showAdult: boolean };

/** show: 마이페이지는 둘 다, 설정의 콘텐츠 기본 설정은 관계 장르만 보여 준다(성인작 보기는 세이프티 필터에서). */
export function ContentSettings({
  initial,
  adultVerified,
  show = "all",
}: {
  initial: Settings;
  adultVerified: boolean;
  show?: "all" | "pairing";
}) {
  const [settings, setSettings] = useState<Settings>(initial);
  const [pending, startTransition] = useTransition();

  function save(next: Settings) {
    const previous = settings;
    setSettings(next);
    startTransition(async () => {
      const result = await saveSetting(() => updateContentSettings(next));
      if (!result.ok) {
        setSettings(previous);
        toast.error(result.error);
        return;
      }
      // 홈은 이 브라우저에 고른 값(쿠키)을 먼저 따르므로 함께 맞춘다.
      writePairingCookie(next.preferredPairing);
      settingSaved();
    });
  }

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-3">
        <div className="flex items-center gap-2">
          <p className="text-body font-semibold">좋아하는 관계 장르</p>
          {pending && <Loader2 className="size-3.5 animate-spin text-muted-foreground" />}
        </div>
        <RadioGroup
          value={settings.preferredPairing}
          onValueChange={(v) => save({ ...settings, preferredPairing: v as PairingFilter })}
          className="grid grid-cols-1 gap-2 sm:grid-cols-2"
          aria-label="좋아하는 관계 장르"
        >
          {PAIRING_FILTER_OPTIONS.map((g) => (
            <Label
              key={g.value}
              htmlFor={`pairing-${g.value}`}
              className={cn(
                "flex cursor-pointer flex-col items-start gap-1 rounded-card border bg-muted/30 p-3.5 transition-colors hover:bg-muted/60",
                settings.preferredPairing === g.value && "border-primary/60 bg-primary/10 hover:bg-primary/10",
              )}
            >
              <span className="flex items-center gap-2 text-body font-semibold">
                <RadioGroupItem id={`pairing-${g.value}`} value={g.value} disabled={pending} />
                {g.label}
              </span>
              <span className="text-sub font-normal text-muted-foreground">{g.hint}</span>
            </Label>
          ))}
        </RadioGroup>
      </div>

      {show === "all" && (
        <div className="flex flex-col gap-3 rounded-card border bg-muted/30 p-4">
          <div className="flex items-start justify-between gap-4">
            <div className="flex min-w-0 flex-col gap-1">
              <Label htmlFor="show-adult" className="font-semibold">
                성인 콘텐츠 표시
                <span className="rounded bg-red-600 px-1 py-px text-xs font-bold text-white">19</span>
              </Label>
              <p className="text-xs leading-relaxed text-muted-foreground">
                켜면 성인 인증이 필요한 캐릭터도 목록과 검색에 함께 보여요.
              </p>
            </div>
            <Switch
              id="show-adult"
              checked={settings.showAdult}
              disabled={!adultVerified || pending}
              onCheckedChange={(v) => save({ ...settings, showAdult: v })}
            />
          </div>
          {adultVerified ? (
            <p className="flex items-center gap-1.5 text-label font-medium text-muted-foreground">
              <ShieldCheck className="size-3.5" /> 성인 인증이 완료된 계정이에요.
            </p>
          ) : (
            <p className="flex items-start gap-1.5 text-xs leading-relaxed text-muted-foreground">
              <ShieldAlert className="mt-px size-3.5 shrink-0" />
              <span>
                성인 인증을 마쳐야 켤 수 있어요.{" "}
                <Link href="/settings/safety" className="font-medium text-primary hover:underline">
                  성인 인증하기
                </Link>
              </span>
            </p>
          )}
        </div>
      )}
    </div>
  );
}
