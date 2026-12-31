import type { ReactNode } from "react";
import { ChevronDown } from "lucide-react";
import { cn } from "@/lib/utils";

/**
 * 선택 항목을 접어 두는 묶음. 접혀 있어도 적어 둔 값(summary)이 한 줄로 보이고, 값이 없으면 무엇을 넣는 곳인지(hint)를 보여 준다.
 * 문제 목록·가이드가 안의 칸을 가리키면 펼쳐지게 details로 만든다(problem-target의 reveal).
 */
export function Fold({ title, badge, summary, hint, open, className, children }: {
  title: ReactNode;
  badge?: ReactNode;
  summary?: string;
  hint?: ReactNode;
  /** 고칠 곳이 있으면 처음부터 펼친다 */
  open?: boolean;
  className?: string;
  children: ReactNode;
}) {
  return (
    <details open={open || undefined} className={cn("group/fold min-w-0 rounded-2xl border border-border bg-card/60", className)}>
      <summary className="flex min-h-14 cursor-pointer list-none items-center gap-3 rounded-2xl px-4 py-2.5 outline-none focus-visible:ring-3 focus-visible:ring-ring/50 [&::-webkit-details-marker]:hidden">
        <span className="flex min-w-0 flex-1 flex-col gap-0.5">
          <span className="flex flex-wrap items-center gap-1.5 text-[15px] font-semibold">{title}{badge}</span>
          {summary ? (
            <span className="truncate text-xs text-foreground/80" data-track-mask>{summary}</span>
          ) : (
            hint && <span className="text-xs text-muted-foreground">{hint}</span>
          )}
        </span>
        <ChevronDown aria-hidden className="size-4 shrink-0 text-muted-foreground transition-transform group-open/fold:rotate-180" />
      </summary>
      <div className="flex min-w-0 flex-col gap-5 border-t border-border p-4">{children}</div>
    </details>
  );
}
