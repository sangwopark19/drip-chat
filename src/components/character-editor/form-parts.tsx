"use client";

import type { ComponentProps } from "react";
import { Slider as SliderPrimitive } from "radix-ui";
import { cn } from "@/lib/utils";

/*
 * 시작 상황·로어북·기타 설정 탭이 함께 쓰는 선택 조각 (라벨·입력 상자는 field.tsx).
 */

/** 가로로 늘어놓는 선택 버튼 (공개 여부·이용 대상·일괄/개별 등) */
export function OptionButton({
  selected,
  invalid,
  className,
  ...props
}: ComponentProps<"button"> & { selected: boolean; invalid?: boolean }) {
  return (
    <button
      type="button"
      aria-pressed={selected}
      className={cn(
        "flex min-h-11 min-w-11 items-center justify-center gap-1.5 rounded-xl border px-3 py-2 text-center text-sm font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-40",
        selected
          ? "border-primary bg-primary/15 text-foreground"
          : "border-border text-muted-foreground hover:bg-accent hover:text-foreground disabled:hover:bg-transparent disabled:hover:text-muted-foreground",
        invalid && !selected && "border-destructive/70",
        className,
      )}
      {...props}
    />
  );
}

/** 값 하나짜리 슬라이더. 손잡이에 이름과 읽어 줄 값을 붙인다(ui/slider는 손잡이 속성을 못 넘긴다) */
export function ValueSlider({
  min,
  max,
  value,
  onChange,
  label,
  valueText,
  disabled,
  className,
}: {
  min: number;
  max: number;
  value: number;
  onChange: (value: number) => void;
  label: string;
  valueText?: string;
  disabled?: boolean;
  className?: string;
}) {
  return (
    <SliderPrimitive.Root
      min={min}
      max={max}
      step={1}
      value={[value]}
      onValueChange={([next]) => next !== undefined && next !== value && onChange(next)}
      disabled={disabled}
      className={cn("relative flex h-11 w-full touch-none items-center select-none data-disabled:opacity-50", className)}
    >
      <SliderPrimitive.Track className="relative h-1.5 grow overflow-hidden rounded-full bg-muted">
        <SliderPrimitive.Range className="absolute h-full bg-primary" />
      </SliderPrimitive.Track>
      <SliderPrimitive.Thumb
        aria-label={label}
        aria-valuetext={valueText}
        className="block size-4 rounded-full border-2 border-primary bg-white shadow-sm ring-ring/50 transition-[box-shadow] hover:ring-3 focus-visible:ring-3 focus-visible:outline-hidden"
      />
    </SliderPrimitive.Root>
  );
}

/** 정해진 단계 중 하나를 고르는 슬라이더 + 단계 이름 (출력량 0.5x~4x, 생각 빠름~깊음) */
export function StepSlider<T extends string | number>({
  options,
  value,
  onChange,
  label,
  disabled,
}: {
  /** note: 선택지 아래 작은 글씨 (예: +24). 선택지가 7개 이상인 격자에서만 보인다 */
  options: readonly { value: T; label: string; note?: string }[];
  value: T;
  onChange: (value: T) => void;
  label: string;
  disabled?: boolean;
}) {
  const index = Math.max(
    0,
    options.findIndex((o) => o.value === value),
  );
  const last = Math.max(options.length - 1, 1);
  return (
    <div className="flex flex-col px-1">
      <ValueSlider
        min={0}
        max={options.length - 1}
        value={index}
        onChange={(i) => {
          const option = options[i];
          if (option) onChange(option.value);
        }}
        label={label}
        valueText={options[index]?.label}
        disabled={disabled}
      />
      {options.length > 6 ? (
        <div role="group" aria-label={label} className="grid grid-cols-4 gap-1.5">
          {options.map(o => (
            <button key={o.value} type="button" disabled={disabled} aria-pressed={value === o.value}
              aria-label={[label, o.label, o.note].filter(Boolean).join(" ")}
              className="min-h-11 rounded-lg border px-1 text-xs font-medium break-keep disabled:cursor-not-allowed aria-pressed:border-primary aria-pressed:bg-primary/10 aria-pressed:text-primary"
              onClick={() => onChange(o.value)}>
              {o.label}
              {o.note && <span className="block text-xs font-normal tabular-nums opacity-80">{o.note}</span>}
            </button>
          ))}
        </div>
      ) : (
        <div className="relative h-11 text-xs">
          {options.map((o, i) => (
            <button
              key={String(o.value)}
              type="button"
              disabled={disabled}
              onClick={() => onChange(o.value)}
              tabIndex={-1}
              className={cn(
                "absolute top-0 flex h-11 min-w-11 items-start justify-center whitespace-nowrap tabular-nums text-muted-foreground transition-colors hover:text-foreground disabled:pointer-events-none",
                i === 0 ? "justify-start" : i === options.length - 1 && "justify-end",
                i === index && "font-semibold text-primary hover:text-primary",
              )}
              style={{
                left: `${(i / last) * 100}%`,
                transform: i === 0 ? undefined : i === options.length - 1 ? "translateX(-100%)" : "translateX(-50%)",
              }}
            >
              {o.label}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
