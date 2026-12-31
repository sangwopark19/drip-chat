"use client";

import type { ComponentProps, ReactNode } from "react";
import { Info } from "lucide-react";
import { Label } from "@/components/ui/label";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { cn } from "@/lib/utils";
import { TAP } from "./tap";

/** 필수 항목 표시 (투킷의 파란 *) */
export function RequiredMark() {
  return (
    <span className="text-primary" aria-hidden>
      *
    </span>
  );
}

/**
 * 라벨 옆 ⓘ 설명. 휴대폰에서도 열리도록 툴팁 대신 눌러서 여는 팝오버를 쓴다.
 * children 안의 줄바꿈(\n)은 그대로 보여 준다.
 */
export function InfoTip({ children, label = "설명 보기", className }: { children: ReactNode; label?: string; className?: string }) {
  return (
    <Popover>
      <PopoverTrigger asChild>
        <button
          type="button"
          aria-label={label}
          className={cn(
            TAP,
            "inline-flex size-5 shrink-0 items-center justify-center rounded-full text-muted-foreground transition-colors hover:text-foreground",
            className,
          )}
        >
          <Info className="size-3.5" />
        </button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-72 whitespace-pre-line text-xs leading-relaxed">
        {children}
      </PopoverContent>
    </Popover>
  );
}

/** 글자 수 표시 `12/500`. 한도를 넘으면 빨갛게 강조한다 */
export function CharCount({ count, max, className }: { count: number; max: number; className?: string }) {
  return (
    <span className={cn("shrink-0 text-xs tabular-nums text-muted-foreground", count > max && "font-semibold text-destructive", className)}>
      {count.toLocaleString()} / {max.toLocaleString()}
      {count > max && <span role="status"> · {(count - max).toLocaleString()}자 초과</span>}
    </span>
  );
}

export function Field({
  label,
  htmlFor,
  required,
  info,
  description,
  hint,
  count,
  max,
  action,
  className,
  children,
}: {
  label: ReactNode;
  htmlFor?: string;
  required?: boolean;
  /** 라벨 옆 ⓘ 설명 */
  info?: ReactNode;
  /** 라벨 아래 설명 (투킷처럼 입력칸 위) */
  description?: ReactNode;
  hint?: ReactNode;
  count?: number;
  max?: number;
  action?: ReactNode;
  className?: string;
  children: ReactNode;
}) {
  const showCount = count !== undefined && max !== undefined;
  return (
    <div className={cn("flex min-w-0 flex-col gap-2", className)}>
      <div className="flex flex-col gap-1">
        <div className="flex min-h-7 items-center justify-between gap-2">
          <span className="flex items-center gap-1">
            <Label htmlFor={htmlFor} className="gap-1 text-[15px] font-semibold">
              {label}
              {required && <RequiredMark />}
            </Label>
            {info && <InfoTip>{info}</InfoTip>}
          </span>
          {action}
        </div>
        {description && <p className="whitespace-pre-line text-xs leading-relaxed text-muted-foreground">{description}</p>}
      </div>
      {children}
      {(hint || showCount) && (
        <div className="flex items-start justify-between gap-3 text-xs leading-relaxed text-muted-foreground">
          <div className="min-w-0">{hint}</div>
          {showCount && <CharCount count={count} max={max} />}
        </div>
      )}
    </div>
  );
}

/**
 * 투킷식 입력 상자: 테두리 안에 입력칸과 글자 수(왼쪽 아래)를 함께 둔다.
 * invalid면 등록 검사에서 빠진 필수 항목처럼 빨간 테두리를 그린다.
 */
export function InputBox({
  count,
  max,
  invalid,
  header,
  footer,
  className,
  children,
}: {
  count?: number;
  max?: number;
  invalid?: boolean;
  /** 입력칸 위에 붙는 도구 줄 */
  header?: ReactNode;
  /** 글자 수 오른쪽에 둘 것 (자동 생성 버튼 등) */
  footer?: ReactNode;
  className?: string;
  children: ReactNode;
}) {
  const over = count !== undefined && max !== undefined && count > max;
  return (
    <div
      className={cn(
        "flex min-w-0 flex-col rounded-xl border border-input bg-card transition-colors focus-within:border-ring focus-within:ring-2 focus-within:ring-ring/25",
        (invalid || over) && "border-destructive ring-3 ring-destructive/20 dark:border-destructive/50 dark:ring-destructive/40",
        className,
      )}
    >
      {header}
      {children}
      {(count !== undefined || footer) && (
        <div className="flex min-h-7 items-center justify-between gap-2 px-3 pb-2">
          {count !== undefined && max !== undefined ? <CharCount count={count} max={max} /> : <span />}
          {footer}
        </div>
      )}
    </div>
  );
}

/** InputBox 안에 넣는 테두리 없는 한 줄 입력 */
export function boxedInputClass(className?: string) {
  return cn(
    "h-11 w-full min-w-0 bg-transparent px-3 pt-2 text-base outline-none placeholder:text-muted-foreground disabled:cursor-not-allowed disabled:opacity-50 md:text-[15px]",
    className,
  );
}

/** InputBox 안에 넣는 테두리 없는 여러 줄 입력 */
export function BoxedTextarea({ className, ...props }: ComponentProps<"textarea">) {
  return (
    <textarea
      data-slot="textarea"
      className={cn(
        "field-sizing-content min-h-24 w-full resize-none bg-transparent px-3 py-2.5 text-base leading-relaxed outline-none placeholder:text-muted-foreground disabled:cursor-not-allowed disabled:opacity-50 md:text-[15px]",
        className,
      )}
      {...props}
    />
  );
}

export function Section({
  title,
  description,
  action,
  className,
  children,
}: {
  title: ReactNode;
  description?: ReactNode;
  action?: ReactNode;
  className?: string;
  children: ReactNode;
}) {
  return (
    <section className={cn("flex flex-col gap-5 rounded-2xl border border-border bg-card/60 p-4 sm:p-5", className)}>
      <div className="flex items-start justify-between gap-3">
        <div className="flex min-w-0 flex-col gap-1">
          <h2 className="text-base font-semibold">{title}</h2>
          {description && <p className="whitespace-pre-line text-xs leading-relaxed text-muted-foreground">{description}</p>}
        </div>
        {action}
      </div>
      {children}
    </section>
  );
}

/** 라디오 선택지를 카드로 그릴 때 쓰는 Label 클래스 */
export const optionCard =
  "flex cursor-pointer items-start gap-2.5 rounded-xl border border-border px-3.5 py-3 font-normal transition-colors hover:bg-accent/50 has-[[data-state=checked]]:border-primary has-[[data-state=checked]]:bg-primary/10";

export function InfoBox({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <div
      className={cn(
        "rounded-xl border border-primary/20 bg-primary/5 px-3.5 py-3 text-xs leading-relaxed text-muted-foreground",
        className,
      )}
    >
      {children}
    </div>
  );
}
