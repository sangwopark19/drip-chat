"use client";

import { useId, type ReactNode } from "react";
import { cn } from "@/lib/utils";

export type DateParts = { y: string; m: string; d: string };
export const EMPTY_DATE: DateParts = { y: "", m: "", d: "" };
export const dateReady = (date: DateParts) => Boolean(date.y && date.m && date.d);
export const dateNumbers = (date: DateParts) => ({ y: Number(date.y), m: Number(date.m), d: Number(date.d) });

const FIELD = "h-11 w-full min-w-0 rounded-xl border border-input bg-card px-3 text-base disabled:opacity-50";
const range = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => from + i);

export function Field({ label, note, children }: { label: string; note?: string; children: ReactNode }) {
  return (
    <fieldset className="flex flex-col gap-2">
      <legend className="mb-2 text-sm font-semibold">
        {label} {note && <span className="font-normal text-muted-foreground">({note})</span>}
      </legend>
      {children}
    </fieldset>
  );
}

export function DateSelects({ value, thisYear, onChange }: { value: DateParts; thisYear: number; onChange: (value: DateParts) => void }) {
  const years = range(1920, thisYear).reverse();
  const parts = [["y", "연도", "년", years], ["m", "월", "월", range(1, 12)], ["d", "일", "일", range(1, 31)]] as const;
  return (
    <div className="grid grid-cols-[1.3fr_1fr_1fr] gap-2">
      {parts.map(([key, label, unit, numbers]) => (
        <select key={key} aria-label={`태어난 ${label}`} className={FIELD} value={value[key]} onChange={(e) => onChange({ ...value, [key]: e.target.value })}>
          <option value="" disabled>{label}</option>
          {numbers.map((n) => <option key={n} value={n}>{n}{unit}</option>)}
        </select>
      ))}
    </div>
  );
}

export function TimeInput({ value, disabled, onChange }: { value: string; disabled?: boolean; onChange: (value: string) => void }) {
  return <input type="time" aria-label="태어난 시각" className={FIELD} value={value} disabled={disabled} onChange={(e) => onChange(e.target.value)} />;
}

export function Check({ checked, onChange, children }: { checked: boolean; onChange: (checked: boolean) => void; children: ReactNode }) {
  return (
    <label className="flex min-h-9 w-fit items-center gap-2 text-sm">
      <input type="checkbox" className="size-4 accent-primary" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      {children}
    </label>
  );
}

export function Segments<T extends string>({ label, value, options, onChange }: {
  label: string; value: T; options: readonly (readonly [T, string])[]; onChange: (value: T) => void;
}) {
  const name = useId();
  return (
    <div role="radiogroup" aria-label={label} className="flex gap-2">
      {options.map(([id, text]) => (
        <label key={id} className={cn("flex h-11 flex-1 cursor-pointer items-center justify-center rounded-xl border border-border text-sm has-focus-visible:ring-2 has-focus-visible:ring-ring",
          value === id && "border-primary bg-primary font-semibold text-primary-foreground")}>
          <input type="radio" className="sr-only" name={name} checked={value === id} onChange={() => onChange(id)} />
          {text}
        </label>
      ))}
    </div>
  );
}
