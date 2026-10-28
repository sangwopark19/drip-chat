import type { ReactNode } from "react";
import { Label } from "@/components/ui/label";
import { cn } from "@/lib/utils";

export function Field({
  label,
  htmlFor,
  required,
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
      <div className="flex min-h-7 items-center justify-between gap-2">
        <Label htmlFor={htmlFor} className="gap-1">
          {label}
          {required && <span className="text-primary">*</span>}
        </Label>
        {action}
      </div>
      {children}
      {(hint || showCount) && (
        <div className="flex items-start justify-between gap-3 text-xs leading-relaxed text-muted-foreground">
          <div className="min-w-0">{hint}</div>
          {showCount && (
            <span className={cn("shrink-0 tabular-nums", count >= max && "text-primary")}>
              {count.toLocaleString()} / {max.toLocaleString()}
            </span>
          )}
        </div>
      )}
    </div>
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
          {description && <p className="text-xs leading-relaxed text-muted-foreground">{description}</p>}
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
