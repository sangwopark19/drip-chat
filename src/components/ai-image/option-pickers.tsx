"use client";

import type { ReactNode } from "react";
import { Asterisk, CircleCheck } from "lucide-react";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import {
  IMAGE_GENDERS,
  IMAGE_MAX_COUNT,
  IMAGE_RATIOS,
  IMAGE_STYLES,
  imageStylePreview,
  type ImageGender,
  type ImageRatio,
  type ImageStyleId,
} from "@/lib/image-styles";
import { POINT_NAME } from "@/lib/config";
import { cn } from "@/lib/utils";

/*
 * AI 이미지 생성 옵션 (투킷 프로 생성 오른쪽 열과 휴대폰 「생성 세부 설정」).
 * 고른 칸은 테두리·옅은 바탕을 브랜드 색으로, 안 고른 칸은 회색 바탕으로 둔다.
 */

const choice = (active: boolean) =>
  cn(
    "flex flex-1 flex-col items-center justify-center gap-1 rounded-lg border text-base font-medium transition-[background-color,border-color,transform] active:scale-[0.97]",
    active ? "border-primary bg-primary/15 text-foreground" : "border-transparent bg-secondary text-muted-foreground hover:text-foreground",
  );

/** 필수 항목 이름 (이름 옆 별표) */
export function OptionLabel({ children, hint }: { children: ReactNode; hint?: ReactNode }) {
  return (
    <div className="flex flex-col gap-1">
      <span className="flex items-center gap-1 text-base font-medium">
        {children}
        <Asterisk className="size-2.5 text-primary" strokeWidth={3} aria-label="필수" />
      </span>
      {hint && <p className="text-xs text-muted-foreground">{hint}</p>}
    </div>
  );
}

export function GenderPicker({ value, onChange }: { value: ImageGender; onChange: (v: ImageGender) => void }) {
  return (
    <div className="flex flex-col gap-2">
      <OptionLabel>성별</OptionLabel>
      <div className="flex gap-2" role="radiogroup" aria-label="성별">
        {IMAGE_GENDERS.map((g) => (
          <button
            key={g.value}
            type="button"
            role="radio"
            aria-checked={value === g.value}
            onClick={() => onChange(g.value)}
            className={cn(choice(value === g.value), "h-[45px] px-3")}
          >
            {g.label}
          </button>
        ))}
      </div>
    </div>
  );
}

/**
 * 이미지 스타일: 고른 성별의 견본 그림. grid는 데스크톱 오른쪽 열(3열·세로 3:4), row는 휴대폰 가로 스크롤(정사각).
 */
export function StylePicker({
  gender,
  value,
  onChange,
  variant = "grid",
}: {
  gender: ImageGender;
  value: ImageStyleId;
  onChange: (v: ImageStyleId) => void;
  variant?: "grid" | "row";
}) {
  const row = variant === "row";
  return (
    <div className="flex flex-col gap-2">
      <OptionLabel>이미지 스타일</OptionLabel>
      <div
        role="radiogroup"
        aria-label="이미지 스타일"
        className={row ? "scrollbar-none -mx-4 flex gap-2 overflow-x-auto px-4" : "grid grid-cols-3 gap-2"}
      >
        {IMAGE_STYLES.map((s) => {
          const active = value === s.id;
          return (
            <button
              key={s.id}
              type="button"
              role="radio"
              aria-checked={active}
              onClick={() => onChange(s.id)}
              className={cn("flex flex-col items-center gap-1 active:scale-[0.97]", row && "w-[108px] shrink-0")}
            >
              <span
                className={cn(
                  "relative w-full overflow-hidden rounded-lg border-2 bg-secondary transition-colors",
                  row ? "aspect-square" : "aspect-[3/4]",
                  active ? "border-primary" : "border-transparent",
                )}
              >
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={imageStylePreview(gender, s.id)} alt="" loading="lazy" className="size-full object-cover" />
                {active && <CircleCheck className="absolute left-1.5 top-1.5 size-5 fill-primary text-white" />}
              </span>
              <span className={cn("text-sm", active ? "font-medium text-primary" : "text-muted-foreground")}>{s.label}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
}

/** 비율 아이콘 크기 (투킷과 같은 모양: 가장 긴 변 28px 안팎) */
const RATIO_ICON: Record<ImageRatio, [number, number]> = {
  "1:1": [20, 20],
  "4:3": [24, 18],
  "3:4": [18, 24],
  "16:9": [28, 16],
  "9:16": [16, 28],
};

export function RatioPicker({ value, onChange }: { value: ImageRatio; onChange: (v: ImageRatio) => void }) {
  return (
    <div className="flex flex-col gap-2">
      <OptionLabel>이미지 비율</OptionLabel>
      <div className="flex gap-2" role="radiogroup" aria-label="이미지 비율">
        {IMAGE_RATIOS.map((r) => (
          <button
            key={r}
            type="button"
            role="radio"
            aria-checked={value === r}
            onClick={() => onChange(r)}
            className={cn(choice(value === r), "h-[83px] min-w-0 gap-2 px-1")}
          >
            <span className="flex h-7 items-center">
              <span
                aria-hidden
                className="block rounded-[4px] border-2 border-current"
                style={{ width: RATIO_ICON[r][0], height: RATIO_ICON[r][1] }}
              />
            </span>
            <span className="text-sm font-normal">{r}</span>
          </button>
        ))}
      </div>
    </div>
  );
}

export function CountPicker({ value, onChange }: { value: number; onChange: (v: number) => void }) {
  return (
    <div className="flex flex-col gap-2">
      <OptionLabel hint={`생성될 이미지의 수를 선택한 만큼 ${POINT_NAME}이 차감되어요`}>이미지 수</OptionLabel>
      <div className="flex gap-2" role="radiogroup" aria-label="이미지 수">
        {Array.from({ length: IMAGE_MAX_COUNT }, (_, i) => i + 1).map((n) => (
          <button
            key={n}
            type="button"
            role="radio"
            aria-checked={value === n}
            onClick={() => onChange(n)}
            className={cn(choice(value === n), "h-[45px] px-3")}
          >
            {n}개
          </button>
        ))}
      </div>
    </div>
  );
}

/** 성인 이미지 (노골적 수위에서 성인 인증 사용자에게만 보인다) */
export function AdultSwitch({ checked, onChange }: { checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <div className="flex items-start justify-between gap-4 rounded-lg bg-secondary px-3.5 py-3">
      <div className="flex flex-col gap-1">
        <Label htmlFor="ai-image-adult" className="gap-1.5">
          성인 이미지
          <span className="rounded bg-red-600 px-1 py-px text-[10px] font-bold text-white">19</span>
        </Label>
        <p className="text-xs leading-relaxed text-muted-foreground">미성년자로 보이는 인물은 어떤 경우에도 만들 수 없어요.</p>
      </div>
      <Switch id="ai-image-adult" checked={checked} onCheckedChange={onChange} />
    </div>
  );
}
