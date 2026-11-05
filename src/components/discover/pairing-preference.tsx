"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Check } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { PAIRING_FILTER_OPTIONS, writePairingCookie, type PairingFilter } from "@/lib/pairing";
import { cn } from "@/lib/utils";

/** 카드 그림은 `pnpm art:generate`로 만든 public/images/preference/ 이미지 */
const CAPTIONS: Record<PairingFilter, string> = { all: "다 좋아요", bl: "남자 × 남자", hl: "남자 × 여자", gl: "여자 × 여자" };
const OPTIONS = PAIRING_FILTER_OPTIONS.map((o) => ({ ...o, caption: CAPTIONS[o.value], image: `/images/preference/${o.value}.webp` }));

/** 첫 방문 시 좋아하는 관계 장르(BL·HL·GL)를 묻는다. 선택은 쿠키에 저장해 홈 섹션 구성에 쓴다. */
export function PairingPreferenceDialog({ initialOpen }: { initialOpen: boolean }) {
  const router = useRouter();
  const [open, setOpen] = useState(initialOpen);
  const [value, setValue] = useState<PairingFilter>("all");

  const save = (v: PairingFilter) => {
    writePairingCookie(v);
    setOpen(false);
    router.refresh();
  };

  return (
    <Dialog open={open} onOpenChange={(o) => (!o ? save("all") : setOpen(o))}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>어떤 이야기를 좋아하세요?</DialogTitle>
          <DialogDescription>홈 추천에 반영돼요. 나중에 홈 상단에서 바꿀 수 있어요.</DialogDescription>
        </DialogHeader>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          {OPTIONS.map((o) => (
            <button
              key={o.value}
              type="button"
              onClick={() => setValue(o.value)}
              aria-pressed={value === o.value}
              className={cn(
                "relative flex aspect-[4/5] flex-col items-center justify-end overflow-hidden rounded-xl border-2 border-transparent bg-muted/40 px-1.5 pb-3 text-white transition",
                value === o.value && "border-primary",
              )}
            >
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={o.image} alt="" className="absolute inset-0 size-full object-cover" />
              <span aria-hidden className="absolute inset-x-0 bottom-0 h-3/5 bg-gradient-to-t from-black/85 to-transparent" />
              <span
                aria-hidden
                className={cn(
                  "absolute left-2 top-2 flex size-5 items-center justify-center rounded-md border border-white/60 bg-black/40",
                  value === o.value && "border-primary bg-primary",
                )}
              >
                {value === o.value && <Check className="size-3.5" />}
              </span>
              <span className="relative text-sm font-bold">{o.label}</span>
              <span className="relative mt-0.5 text-center text-[11px] leading-tight text-white/80">{o.caption}</span>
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

export function PairingSwitch({ value }: { value: PairingFilter }) {
  const router = useRouter();
  return (
    <div className="flex gap-1 rounded-full bg-muted p-1 text-xs" role="group" aria-label="추천 관계 장르">
      {OPTIONS.map((o) => (
        <button
          key={o.value}
          type="button"
          aria-pressed={value === o.value}
          onClick={() => {
            writePairingCookie(o.value);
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
