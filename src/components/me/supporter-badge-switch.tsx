"use client";

import { useTransition } from "react";
import { toast } from "sonner";
import { setSupporterBadge } from "@/app/(main)/me/club/actions";
import { SWITCH_HIT } from "@/components/settings/settings-shell";
import { Switch } from "@/components/ui/switch";

/** 서포터 배지 표시 동의 (아른 클럽 남작 이상) */
export function SupporterBadgeSwitch({ on, disabled }: { on: boolean; disabled: boolean }) {
  const [pending, startTransition] = useTransition();
  return (
    <Switch
      checked={on}
      disabled={disabled || pending}
      aria-label="서포터 배지 표시"
      className={SWITCH_HIT}
      onCheckedChange={(v) =>
        startTransition(async () => {
          const res = await setSupporterBadge(v);
          if (!res.ok) return void toast.error(res.error);
          toast.success(v ? "프로필에 서포터 배지를 보여요" : "서포터 배지를 숨겼어요");
        })
      }
    />
  );
}
