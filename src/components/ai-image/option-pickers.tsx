"use client";

import { useState, type ReactNode } from "react";
import { Check, Minus, Plus } from "lucide-react";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import {
  IMAGE_GENDERS,
  IMAGE_MAX_COUNT,
  IMAGE_RATIO_LABELS,
  IMAGE_RATIOS,
  IMAGE_STYLES,
  imageStylePreview,
  type ImageGender,
  type ImageRatio,
  type ImageStyleId,
} from "@/lib/image-styles";
import { cn } from "@/lib/utils";
import { CHIP } from "./constants";

/*
 * AI 이미지 만들기의 단계 카드 부품 (2026-11 단계 카드형): 번호 붙은 단계 제목, 인물 성별, 그림체 카드, 구도, 장수.
 * 고른 칸은 브랜드 색 테두리와 옅은 바탕으로, 안 고른 칸은 회색 바탕으로 둔다.
 */

/** 「1 그림체를 골라 주세요」처럼 번호 붙은 단계 제목. 오른쪽(aside)에 그 단계의 보조 선택을 둔다 */
export function StepHeader({ step, title, id, aside }: { step: number; title: string; id: string; aside?: ReactNode }) {
  return (
    <div className="flex flex-wrap items-center gap-x-2 gap-y-3">
      <span aria-hidden className="flex size-7 items-center justify-center rounded-full bg-secondary text-sub font-bold text-foreground">
        {step}
      </span>
      <h2 id={id} className="text-title">
        {title}
      </h2>
      {aside && <div className="ml-auto">{aside}</div>}
    </div>
  );
}

/** 작은 두 칸 전환 (인물 성별·쓰는 방식) */
export function Segmented<T extends string>({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: T;
  options: readonly { value: T; label: string }[];
  onChange: (v: T) => void;
}) {
  return (
    <div role="radiogroup" aria-label={label} className="flex h-11 items-center rounded-full bg-secondary p-1">
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          role="radio"
          aria-checked={value === o.value}
          onClick={() => onChange(o.value)}
          className={cn(
            CHIP,
            "px-2.5 transition-colors",
            value === o.value ? "bg-background font-semibold text-foreground" : "text-muted-foreground hover:text-foreground",
          )}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

export function GenderToggle({ value, onChange }: { value: ImageGender; onChange: (v: ImageGender) => void }) {
  return (
    <Segmented
      label="인물 성별"
      value={value}
      options={IMAGE_GENDERS.map((g) => ({ value: g.value, label: `${g.label} 인물` }))}
      onChange={onChange}
    />
  );
}

/**
 * 그림체 카드: 고른 성별의 견본 그림(4:5)과 이름·한 줄 설명. 데스크톱은 6칸 한 줄,
 * 휴대폰(compact)은 3칸으로 처음 3개만 보이고 「더 보기」로 나머지를 연다(고른 그림체가 뒤쪽이면 처음부터 펼친다).
 */
export function StyleCards({
  gender,
  value,
  onChange,
  compact = false,
}: {
  gender: ImageGender;
  value: ImageStyleId;
  onChange: (v: ImageStyleId) => void;
  compact?: boolean;
}) {
  const [more, setMore] = useState(false);
  const selectedIndex = IMAGE_STYLES.findIndex((s) => s.id === value);
  const visible = compact && !more && selectedIndex < 3 ? IMAGE_STYLES.slice(0, 3) : IMAGE_STYLES;
  return (
    <div className="flex flex-col gap-2">
      <div role="radiogroup" aria-label="그림체" className={cn("grid gap-3", compact ? "grid-cols-3 gap-2" : "grid-cols-6")}>
        {visible.map((s) => {
          const active = value === s.id;
          return (
            <button
              key={s.id}
              type="button"
              role="radio"
              aria-checked={active}
              onClick={() => onChange(s.id)}
              className="flex flex-col gap-1.5 text-left transition-transform active:scale-[0.98]"
            >
              <span
                className={cn(
                  "relative block aspect-[4/5] w-full overflow-hidden rounded-poster bg-secondary outline-offset-2",
                  active ? "outline outline-[3px] outline-primary" : "outline-none",
                )}
              >
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={imageStylePreview(gender, s.id)} alt="" loading="lazy" className="size-full object-cover" />
                {active && (
                  <span className="absolute right-2 top-2 flex size-6 items-center justify-center rounded-full bg-primary text-primary-foreground">
                    <Check className="size-4" strokeWidth={3} />
                  </span>
                )}
              </span>
              <span className={cn("text-sub font-bold", active && "text-primary")}>{s.label}</span>
              {!compact && <span className="text-label text-muted-foreground">{s.hint}</span>}
            </button>
          );
        })}
      </div>
      {compact && visible.length < IMAGE_STYLES.length && (
        <button type="button" onClick={() => setMore(true)} className="h-11 rounded-full border border-border text-sub text-muted-foreground hover:text-foreground">
          그림체 {IMAGE_STYLES.length - visible.length}개 더 보기
        </button>
      )}
    </div>
  );
}

/** 구도(비율): 이름 붙은 알약 버튼 */
export function RatioPills({ value, onChange }: { value: ImageRatio; onChange: (v: ImageRatio) => void }) {
  return (
    <div role="radiogroup" aria-label="구도" className="flex flex-wrap gap-1.5">
      {IMAGE_RATIOS.map((r) => (
        <button
          key={r}
          type="button"
          role="radio"
          aria-checked={value === r}
          onClick={() => onChange(r)}
          className={cn(
            "h-11 rounded-full border px-4 text-sub transition-colors",
            value === r
              ? "border-primary bg-primary/15 font-semibold text-foreground"
              : "border-transparent bg-secondary text-muted-foreground hover:text-foreground",
          )}
        >
          {IMAGE_RATIO_LABELS[r]}
        </button>
      ))}
    </div>
  );
}

/** 장수: − n장 + */
export function CountStepper({ value, onChange }: { value: number; onChange: (v: number) => void }) {
  return (
    <div className="flex items-center rounded-full bg-secondary" role="group" aria-label="장수">
      <button
        type="button"
        onClick={() => onChange(Math.max(1, value - 1))}
        disabled={value <= 1}
        aria-label="한 장 줄이기"
        className="flex size-11 items-center justify-center rounded-full hover:bg-accent disabled:opacity-40"
      >
        <Minus className="size-4" />
      </button>
      <span className="min-w-11 text-center text-body font-semibold tabular-nums" aria-live="polite">
        {value}장
      </span>
      <button
        type="button"
        onClick={() => onChange(Math.min(IMAGE_MAX_COUNT, value + 1))}
        disabled={value >= IMAGE_MAX_COUNT}
        aria-label="한 장 늘리기"
        className="flex size-11 items-center justify-center rounded-full hover:bg-accent disabled:opacity-40"
      >
        <Plus className="size-4" />
      </button>
    </div>
  );
}

/** 성인 그림 (노골적 수위에서 성인 인증 사용자에게만 보인다) */
export function AdultSwitch({ checked, onChange }: { checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <div className="flex items-center justify-between gap-4 rounded-xl bg-secondary px-3.5 py-1">
      <Label htmlFor="ai-image-adult" className="min-h-11 flex-1 flex-wrap gap-1.5">
        성인 그림
        <span className="rounded bg-red-600 px-1 py-px text-label font-bold text-white">19</span>
        <span className="text-label font-normal text-muted-foreground">미성년자로 보이는 인물은 그리지 않아요</span>
      </Label>
      <Switch id="ai-image-adult" checked={checked} onCheckedChange={onChange} className="after:-inset-y-3.5" />
    </div>
  );
}
