"use client";

import { useState, type KeyboardEvent } from "react";
import { Check } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { cn } from "@/lib/utils";
import { DRAFT_LIMITS } from "@/lib/validation/character";
import { EMOTION_PRESETS, SITUATION_PRESETS } from "./emotion-presets";

/** 감정·상황 라벨 선택 드로어 (프리셋 + 직접 입력) */
export function EmotionDrawer({
  open,
  onOpenChange,
  value,
  used,
  onSelect,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  value: string;
  /** 이미 다른 이미지에 쓴 라벨 */
  used: string[];
  onSelect: (label: string) => void;
}) {
  const [custom, setCustom] = useState("");
  const usedSet = new Set(used);

  function pick(label: string) {
    const next = label.trim().slice(0, DRAFT_LIMITS.emotion);
    if (!next) return;
    onSelect(next);
    setCustom("");
    onOpenChange(false);
  }

  function onKey(e: KeyboardEvent<HTMLInputElement>) {
    if (e.nativeEvent.isComposing) return;
    if (e.key === "Enter") {
      e.preventDefault();
      pick(custom);
    }
  }

  const chip = (label: string) => (
    <button
      key={label}
      type="button"
      onClick={() => pick(label)}
      className={cn(
        "inline-flex h-8 items-center gap-1 rounded-full border px-3 text-xs font-medium transition-colors",
        value === label
          ? "border-primary bg-primary/15 text-foreground"
          : "border-border text-muted-foreground hover:border-primary/50 hover:text-foreground",
      )}
    >
      {value === label && <Check className="size-3" />}
      {label}
      {usedSet.has(label) && value !== label && <span className="size-1.5 rounded-full bg-primary/70" aria-label="사용 중" />}
    </button>
  );

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side="bottom" className="max-h-[85dvh] gap-0 rounded-t-2xl sm:mx-auto sm:max-w-xl">
        <SheetHeader className="pb-2">
          <SheetTitle>감정·상황 고르기</SheetTitle>
          <SheetDescription>
            AI가 답변에서 이 라벨을 고르면 이미지가 바뀌어요. 점이 찍힌 라벨은 다른 이미지에 이미 쓰고 있어요.
          </SheetDescription>
        </SheetHeader>
        <div className="flex flex-col gap-4 overflow-y-auto px-4 pb-6">
          <div className="flex gap-2">
            <Input
              value={custom}
              maxLength={DRAFT_LIMITS.emotion}
              onChange={(e) => setCustom(e.target.value)}
              onKeyDown={onKey}
              placeholder="직접 입력 (예: 비 맞은 채로)"
              aria-label="감정·상황 직접 입력"
              className="h-10"
            />
            <Button type="button" onClick={() => pick(custom)} disabled={!custom.trim()} className="h-10">
              적용
            </Button>
          </div>
          <section className="flex flex-col gap-2">
            <h3 className="text-sm font-semibold">감정</h3>
            <div className="flex flex-wrap gap-1.5">{EMOTION_PRESETS.map(chip)}</div>
          </section>
          <section className="flex flex-col gap-2">
            <h3 className="text-sm font-semibold">상황</h3>
            <div className="flex flex-wrap gap-1.5">{SITUATION_PRESETS.map(chip)}</div>
          </section>
        </div>
      </SheetContent>
    </Sheet>
  );
}
