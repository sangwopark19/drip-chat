"use client";

import { useState, type KeyboardEvent } from "react";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetDescription, SheetFooter, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { cn } from "@/lib/utils";
import { DRAFT_LIMITS } from "@/lib/validation/character";
import { EMOTION_CHIPS } from "./emotion-presets";
import { CharCount } from "./field";

/**
 * 투킷 감정 서랍 「감정이나 상황을 설정해보세요」: 칩 27개 + 직접 입력, 한 개만 고른다.
 * 「완료」를 눌러야 적용된다.
 */
export function EmotionDrawer({
  open,
  onOpenChange,
  value,
  used = [],
  onSelect,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  value: string;
  /** 이미 다른 이미지에 쓴 라벨 (점으로 표시) */
  used?: string[];
  onSelect: (label: string) => void;
}) {
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side="bottom" className="max-h-[88dvh] gap-0 rounded-t-2xl sm:mx-auto sm:max-w-lg">
        <SheetHeader className="pb-2">
          <SheetTitle>감정이나 상황을 설정해보세요</SheetTitle>
          <SheetDescription className="sr-only">에셋 이미지에 붙일 감정이나 상황을 하나 고르세요.</SheetDescription>
        </SheetHeader>
        {/* 시트가 열릴 때마다 지금 값으로 새로 시작한다 */}
        <EmotionPicker
          value={value}
          used={used}
          onDone={(label) => {
            onSelect(label);
            onOpenChange(false);
          }}
        />
      </SheetContent>
    </Sheet>
  );
}

function EmotionPicker({ value, used, onDone }: { value: string; used: string[]; onDone: (label: string) => void }) {
  const initial = value.trim();
  const [selected, setSelected] = useState(initial);
  const [customs, setCustoms] = useState<string[]>(() => (initial && !EMOTION_CHIPS.includes(initial) ? [initial] : []));
  const [text, setText] = useState("");
  const usedSet = new Set(used.filter((u) => u !== initial));

  function add() {
    const label = text.trim().slice(0, DRAFT_LIMITS.emotion);
    if (!label) return;
    if (!EMOTION_CHIPS.includes(label) && !customs.includes(label)) setCustoms((list) => [...list, label]);
    setSelected(label);
    setText("");
  }

  function onKey(e: KeyboardEvent<HTMLInputElement>) {
    if (e.nativeEvent.isComposing) return;
    if (e.key === "Enter") {
      e.preventDefault();
      add();
    }
  }

  const chip = (label: string) => {
    const active = selected === label;
    return (
      <button
        key={label}
        type="button"
        onClick={() => setSelected(label)}
        aria-pressed={active}
        className={cn(
          "relative inline-flex h-8 items-center rounded-full border px-3 text-xs font-medium transition-colors",
          active
            ? "border-primary bg-primary text-primary-foreground"
            : "border-border text-muted-foreground hover:border-primary/50 hover:text-foreground",
        )}
      >
        {label}
        {usedSet.has(label) && !active && (
          <span className="absolute -right-0.5 -top-0.5 size-2 rounded-full bg-primary" aria-label="다른 에셋에서 사용 중" />
        )}
      </button>
    );
  };

  return (
    <>
      <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto px-4 pb-2">
        <div className="flex flex-wrap gap-1.5">
          {[...EMOTION_CHIPS, ...customs].map(chip)}
        </div>
        <div className="flex flex-col gap-1.5">
          <div className="flex gap-2">
            <div className="flex min-w-0 flex-1 items-center gap-2 rounded-lg border border-input px-3 focus-within:border-ring focus-within:ring-3 focus-within:ring-ring/50 dark:bg-input/30">
              <input
                value={text}
                maxLength={DRAFT_LIMITS.emotion}
                onChange={(e) => setText(e.target.value)}
                onKeyDown={onKey}
                placeholder="원하는 항목이 없으면 직접 입력해주세요"
                aria-label="감정·상황 직접 입력"
                className="h-10 min-w-0 flex-1 bg-transparent text-base outline-none placeholder:text-muted-foreground md:text-sm"
              />
              <CharCount count={text.length} max={DRAFT_LIMITS.emotion} />
            </div>
            <Button type="button" variant="secondary" onClick={add} disabled={!text.trim()} className="h-10 px-4">
              추가
            </Button>
          </div>
        </div>
      </div>
      <SheetFooter className="pt-2">
        <Button
          type="button"
          onClick={() => onDone(selected)}
          disabled={!selected}
          className="bg-primary h-11 w-full font-semibold text-primary-foreground hover:bg-primary/90"
        >
          완료
        </Button>
      </SheetFooter>
    </>
  );
}
