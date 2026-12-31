"use client";

import { useState, type KeyboardEvent } from "react";
import { X } from "lucide-react";
import { cn } from "@/lib/utils";
import { TAP } from "./tap";

/**
 * 쉼표나 Enter로 항목을 추가하는 칩 입력. 한글 조합 중 Enter는 무시한다.
 */
export function ChipInput({
  id,
  value,
  onChange,
  max,
  maxLength,
  normalize = (raw) => raw.trim().slice(0, maxLength),
  prefix,
  placeholder,
  disabled,
  invalid,
  className,
}: {
  id?: string;
  value: string[];
  onChange: (next: string[]) => void;
  max: number;
  maxLength: number;
  normalize?: (raw: string) => string;
  prefix?: string;
  placeholder?: string;
  disabled?: boolean;
  /** 등록 검사에서 빠진 필수 항목 (빨간 테두리) */
  invalid?: boolean;
  className?: string;
}) {
  const [text, setText] = useState("");
  const full = value.length >= max;

  function commit(raw: string) {
    const next = [...value];
    for (const part of raw.split(/[,，\n]/)) {
      const item = normalize(part);
      if (!item || next.includes(item)) continue;
      if (next.length >= max) break;
      next.push(item);
    }
    if (next.length !== value.length) onChange(next);
  }

  function handleChange(input: string) {
    if (/[,，]/.test(input)) {
      const lastComma = Math.max(input.lastIndexOf(","), input.lastIndexOf("，"));
      commit(input.slice(0, lastComma));
      setText(input.slice(lastComma + 1));
      return;
    }
    setText(input);
  }

  function handleKeyDown(e: KeyboardEvent<HTMLInputElement>) {
    if (e.nativeEvent.isComposing) return;
    if (e.key === "Enter") {
      e.preventDefault();
      commit(text);
      setText("");
    } else if (e.key === "Backspace" && !text && value.length) {
      onChange(value.slice(0, -1));
    }
  }

  return (
    // 칩(제작자가 쓴 키워드)과 그 삭제 버튼 이름이 방문 분석 클릭 라벨로 모이지 않게 가린다 (lib/analytics/tracker.ts)
    <div
      data-track-mask
      className={cn(
        "flex min-h-11 w-full flex-wrap items-center gap-x-1.5 rounded-lg border border-input bg-input/30 px-2 focus-within:border-ring focus-within:ring-3 focus-within:ring-ring/50",
        disabled && "pointer-events-none opacity-50",
        invalid && "border-destructive ring-3 ring-destructive/20 dark:border-destructive/50 dark:ring-destructive/40",
        className,
      )}
    >
      {value.map((item) => (
        <span
          key={item}
          className="my-1.5 flex h-8 max-w-full items-center rounded-full bg-secondary pl-3 text-xs font-medium"
        >
          <span className="truncate">
            {prefix}
            {item}
          </span>
          <button
            type="button"
            onClick={() => onChange(value.filter((v) => v !== item))}
            className={cn(TAP, "flex size-8 shrink-0 items-center justify-center rounded-full text-muted-foreground hover:bg-accent hover:text-foreground")}
            aria-label={`${item} 삭제`}
          >
            <X className="size-3.5" />
          </button>
        </span>
      ))}
      <input
        id={id}
        value={text}
        aria-invalid={invalid || undefined}
        onChange={(e) => handleChange(e.target.value)}
        onKeyDown={handleKeyDown}
        onBlur={() => {
          commit(text);
          setText("");
        }}
        disabled={disabled || full}
        maxLength={maxLength + 2}
        placeholder={full ? `최대 ${max}개까지 등록할 수 있어요` : placeholder}
        className="h-11 min-w-28 flex-1 bg-transparent px-1 text-sm outline-none placeholder:text-muted-foreground disabled:cursor-not-allowed"
      />
    </div>
  );
}
