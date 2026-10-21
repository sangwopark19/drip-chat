"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Check } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { GENDER_COOKIE } from "@/lib/config";
import { cn } from "@/lib/utils";

/** 카드 그림은 `pnpm art:generate`로 만든 public/images/preference/ 이미지 */
const OPTIONS = [
  { value: "all", label: "전체", image: "/images/preference/all.webp" },
  { value: "female", label: "여성향", image: "/images/preference/female.webp" },
  { value: "male", label: "남성향", image: "/images/preference/male.webp" },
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
              aria-pressed={value === o.value}
              className={cn(
                "relative flex aspect-[4/5] items-end justify-center overflow-hidden rounded-xl border-2 border-transparent bg-muted/40 pb-3 text-sm font-semibold text-white transition",
                value === o.value && "border-primary",
              )}
            >
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={o.image} alt="" className="absolute inset-0 size-full object-cover" />
              <span aria-hidden className="absolute inset-x-0 bottom-0 h-1/2 bg-gradient-to-t from-black/80 to-transparent" />
              <span
                aria-hidden
                className={cn(
                  "absolute left-2 top-2 flex size-5 items-center justify-center rounded-md border border-white/60 bg-black/40",
                  value === o.value && "border-primary bg-primary",
                )}
              >
                {value === o.value && <Check className="size-3.5" />}
              </span>
              <span className="relative">{o.label}</span>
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
