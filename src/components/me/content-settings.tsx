"use client";

import { useState, useTransition } from "react";
import { Loader2, ShieldCheck, ShieldAlert } from "lucide-react";
import { toast } from "sonner";
import { updateContentSettings } from "@/app/(main)/me/actions";
import { Label } from "@/components/ui/label";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Switch } from "@/components/ui/switch";
import { cn } from "@/lib/utils";
import { PREFERRED_GENDERS, type PreferredGender } from "./limits";

type Settings = { preferredGender: PreferredGender; showAdult: boolean };

export function ContentSettings({ initial, adultVerified }: { initial: Settings; adultVerified: boolean }) {
  const [settings, setSettings] = useState<Settings>(initial);
  const [pending, startTransition] = useTransition();

  function save(next: Settings) {
    const previous = settings;
    setSettings(next);
    startTransition(async () => {
      const result = await updateContentSettings(next);
      if (!result.ok) {
        setSettings(previous);
        toast.error(result.error);
        return;
      }
      toast.success("설정을 저장했어요");
    });
  }

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-3">
        <div className="flex items-center gap-2">
          <p className="text-sm font-medium">추천 성향</p>
          {pending && <Loader2 className="size-3.5 animate-spin text-muted-foreground" />}
        </div>
        <RadioGroup
          value={settings.preferredGender}
          onValueChange={(v) => save({ ...settings, preferredGender: v as PreferredGender })}
          className="grid grid-cols-1 gap-2 sm:grid-cols-3"
          aria-label="추천 성향"
        >
          {PREFERRED_GENDERS.map((g) => (
            <Label
              key={g.value}
              htmlFor={`gender-${g.value}`}
              className={cn(
                "flex cursor-pointer flex-col items-start gap-1.5 rounded-xl border bg-muted/30 p-3.5 transition-colors hover:bg-muted/60",
                settings.preferredGender === g.value && "border-primary/60 bg-primary/10 hover:bg-primary/10",
              )}
            >
              <span className="flex items-center gap-2 font-semibold">
                <RadioGroupItem id={`gender-${g.value}`} value={g.value} disabled={pending} />
                {g.label}
              </span>
              <span className="text-xs font-normal leading-relaxed text-muted-foreground">{g.hint}</span>
            </Label>
          ))}
        </RadioGroup>
      </div>

      <div className="flex flex-col gap-3 rounded-xl border bg-muted/30 p-4">
        <div className="flex items-start justify-between gap-4">
          <div className="flex min-w-0 flex-col gap-1">
            <Label htmlFor="show-adult" className="font-semibold">
              성인 콘텐츠 표시
              <span className="rounded bg-red-600 px-1 py-px text-[10px] font-bold text-white">19</span>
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
          <p className="flex items-center gap-1.5 text-xs font-medium text-emerald-400">
            <ShieldCheck className="size-3.5" /> 성인 인증이 완료된 계정이에요.
          </p>
        ) : (
          <p className="flex items-start gap-1.5 text-xs leading-relaxed text-muted-foreground">
            <ShieldAlert className="mt-px size-3.5 shrink-0 text-amber-400" />
            <span>
              성인 인증은 본인인증 서비스 연동 후 제공될 예정이에요. 현재는 운영자 승인을 통해서만 인증할 수 있어요.
            </span>
          </p>
        )}
      </div>
    </div>
  );
}
