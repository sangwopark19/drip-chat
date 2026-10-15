"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { GENDER_COOKIE } from "@/lib/config";
import { cn } from "@/lib/utils";

const OPTIONS = [
  { value: "all", label: "전체", emoji: "✨" },
  { value: "female", label: "여성향", emoji: "🌙" },
  { value: "male", label: "남성향", emoji: "🔥" },
];


/** 첫 방문 시 추천 성향을 묻는다. 선택은 쿠키에 저장해 홈 섹션 구성에 쓴다. */
export function GenderPreferenceDialog({ initialOpen }: { initialOpen: boolean }) {
  const router = useRouter();
  const [open, setOpen] = useState(initialOpen);
  const [value, setValue] = useState("all");

  const save = (v: string) => {
    document.cookie = `${GENDER_COOKIE}=${v}; path=/; max-age=${60 * 60 * 24 * 365}; samesite=lax`;
    setOpen(false);
    router.refresh();
  };

  return (
    <Dialog open={open} onOpenChange={(o) => (!o ? save("all") : setOpen(o))}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>어떤 캐릭터를 추천해 드릴까요?</DialogTitle>
          <DialogDescription>홈 추천에 반영돼요. 나중에 홈 상단에서 바꿀 수 있어요.</DialogDescription>
        </DialogHeader>
        <div className="grid grid-cols-3 gap-2">
          {OPTIONS.map((o) => (
            <button
              key={o.value}
              type="button"
              onClick={() => setValue(o.value)}
              className={cn(
                "flex aspect-[4/5] flex-col items-center justify-center gap-2 rounded-xl border-2 border-border bg-muted/40 text-sm font-semibold transition",
                value === o.value && "border-primary bg-primary/10",
              )}
            >
              <span className="text-3xl">{o.emoji}</span>
              {o.label}
            </button>
          ))}
        </div>
        <Button className="bg-brand h-11 text-white" onClick={() => save(value)}>
          선택 완료
        </Button>
      </DialogContent>
    </Dialog>
  );
}

export function GenderSwitch({ value }: { value: string }) {
  const router = useRouter();
  return (
    <div className="flex gap-1 rounded-full bg-muted p-1 text-xs">
      {OPTIONS.map((o) => (
        <button
          key={o.value}
          type="button"
          onClick={() => {
            document.cookie = `${GENDER_COOKIE}=${o.value}; path=/; max-age=${60 * 60 * 24 * 365}; samesite=lax`;
            router.refresh();
          }}
          className={cn("rounded-full px-3 py-1 font-medium text-muted-foreground", value === o.value && "bg-background text-foreground shadow")}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}
