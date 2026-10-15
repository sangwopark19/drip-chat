"use client";

import type { ReactNode } from "react";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { POINT_NAME } from "@/lib/config";
import { cn } from "@/lib/utils";
import type { StudioConfig, StudioModel } from "./types";

export function ChipButton({
  active,
  onClick,
  disabled,
  children,
  className,
}: {
  active: boolean;
  onClick: () => void;
  disabled?: boolean;
  children: ReactNode;
  className?: string;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      aria-pressed={active}
      className={cn(
        "inline-flex h-8 shrink-0 items-center justify-center gap-1 rounded-full border px-3 text-xs font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-40",
        active
          ? "border-primary bg-primary/15 text-foreground"
          : "border-border text-muted-foreground hover:border-primary/50 hover:text-foreground",
        className,
      )}
    >
      {children}
    </button>
  );
}

export function OptionRow({ label, hint, children }: { label: ReactNode; hint?: ReactNode; children: ReactNode }) {
  return (
    <div className="flex min-w-0 flex-col gap-2">
      <div className="flex items-baseline justify-between gap-2">
        <span className="text-sm font-medium">{label}</span>
        {hint && <span className="text-xs text-muted-foreground">{hint}</span>}
      </div>
      {children}
    </div>
  );
}

export function StylePicker({ config, value, onChange }: { config: StudioConfig; value: string; onChange: (v: string) => void }) {
  return (
    <div className="flex flex-wrap gap-1.5">
      {config.styles.map((s) => (
        <ChipButton key={s.id || "free"} active={value === s.id} onClick={() => onChange(s.id)}>
          {s.label}
        </ChipButton>
      ))}
    </div>
  );
}

export function AspectPicker({
  config,
  model,
  value,
  onChange,
}: {
  config: StudioConfig;
  model: StudioModel | undefined;
  value: string;
  onChange: (v: string) => void;
}) {
  const ratios = model?.aspectRatios.length ? model.aspectRatios : ["1:1"];
  return (
    <div className="flex flex-wrap gap-1.5">
      {ratios.map((r) => (
        <ChipButton key={r} active={value === r} onClick={() => onChange(r)}>
          <AspectIcon ratio={r} />
          {config.aspectLabels[r] ?? r}
        </ChipButton>
      ))}
    </div>
  );
}

function AspectIcon({ ratio }: { ratio: string }) {
  const [w, h] = ratio.split(":").map(Number);
  const max = Math.max(w || 1, h || 1);
  return (
    <span
      aria-hidden
      className="inline-block rounded-[2px] border border-current"
      style={{ width: `${Math.round(((w || 1) / max) * 12)}px`, height: `${Math.round(((h || 1) / max) * 12)}px` }}
    />
  );
}

export function CountPicker({ max, value, onChange }: { max: number; value: number; onChange: (v: number) => void }) {
  return (
    <div className="flex flex-wrap gap-1.5">
      {Array.from({ length: max }, (_, i) => i + 1).map((n) => (
        <ChipButton key={n} active={value === n} onClick={() => onChange(n)} className="w-12">
          {n}장
        </ChipButton>
      ))}
    </div>
  );
}

export function ModelSelect({
  models,
  value,
  onChange,
  id,
}: {
  models: StudioModel[];
  value: string;
  onChange: (v: string) => void;
  id?: string;
}) {
  if (!models.length) {
    return <p className="rounded-xl bg-muted/50 px-3 py-2.5 text-xs text-muted-foreground">사용할 수 있는 이미지 모델이 없어요.</p>;
  }
  return (
    <Select value={value} onValueChange={onChange}>
      <SelectTrigger id={id} className="w-full data-[size=default]:h-10">
        <SelectValue placeholder="모델 선택" />
      </SelectTrigger>
      <SelectContent position="popper">
        {models.map((m) => (
          <SelectItem key={m.id} value={m.id}>
            <span className="truncate">{m.name}</span>
            {m.allowsAdult && <span className="rounded bg-red-600 px-1 text-[10px] font-bold text-white">19</span>}
            <span className="text-xs text-muted-foreground">
              장당 {m.cost.toLocaleString()} {POINT_NAME}
            </span>
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

/** 성인 토글 상태에 맞는 모델 목록과 선택값 보정 */
export function usableModels(models: StudioModel[], adult: boolean) {
  return models.filter((m) => adult || !m.allowsAdult);
}

export function pickModel(models: StudioModel[], id: string | null | undefined) {
  return models.find((m) => m.id === id) ?? models.find((m) => m.isDefault) ?? models[0];
}

export function pickAspect(model: StudioModel | undefined, ratio: string) {
  if (!model) return ratio || "1:1";
  return model.aspectRatios.includes(ratio) ? ratio : (model.aspectRatios[0] ?? "1:1");
}
