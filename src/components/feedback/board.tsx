import Link from "next/link";
import { CheckCheck, ChevronRight, Clock3, Hammer, Inbox } from "lucide-react";
import { formatDateTime } from "@/components/admin/format";
import type { FeedbackRow } from "@/lib/feedback/data";
import { FEEDBACK_CATEGORIES, type FeedbackStatus } from "@/lib/feedback/options";
import { cn } from "@/lib/utils";

export function FeedbackStatusBadge({ status, inbox }: { status: FeedbackStatus; inbox?: boolean }) {
  const waiting = status === "waiting";
  const Icon = waiting ? Clock3 : CheckCheck;
  return <span className={cn("inline-flex shrink-0 items-center gap-1 rounded-full px-2 py-1 text-xs leading-none font-medium", waiting ? "bg-amber-400/10 text-amber-300" : "bg-emerald-400/10 text-emerald-300")}>
    <Icon aria-hidden className="size-3.5" />{waiting ? "답변 대기" : inbox ? "답변 완료" : "답변 도착"}
  </span>;
}

/** 관리자 '받은 피드백'의 빈 상태 */
export function FeedbackEmpty({ title, children }: { title: string; children?: React.ReactNode }) {
  return <div className="flex flex-col items-center gap-2 rounded-2xl border border-dashed border-foreground/15 px-5 py-8 text-center sm:py-10">
    <span className="mb-1 grid size-10 place-items-center rounded-full bg-muted text-muted-foreground"><Inbox aria-hidden className="size-5" /></span>
    <p className="text-sm font-semibold">{title}</p>
    {children && <div className="text-sm leading-relaxed text-muted-foreground">{children}</div>}
  </div>;
}

export function FeedbackList({ rows, inbox = false, shipped }: { rows: FeedbackRow[]; inbox?: boolean; shipped?: ReadonlySet<string> }) {
  return <ul className="divide-y divide-border/70 overflow-hidden rounded-card border border-border/70 bg-card">
    {rows.map((row) => (
      <li key={row.id}>
        <Link href={`${inbox ? "/admin/feedback-inbox" : "/feedback"}/${row.id}`} className="group flex items-center gap-2 px-4 py-4 transition-colors hover:bg-accent/50 focus-visible:outline-offset-[-3px] sm:gap-4 sm:px-5">
          <div className="flex min-w-0 flex-1 flex-col gap-1.5">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
              <span>{FEEDBACK_CATEGORIES[row.category]}</span>
              {inbox && <><span aria-hidden>·</span><span className="max-w-40 truncate">{row.owner}</span></>}
              {shipped?.has(row.id) && <span className="inline-flex items-center gap-1 rounded-full bg-primary/10 px-2 py-0.5 font-semibold text-primary"><Hammer aria-hidden className="size-3" />개발자 노트에 반영</span>}
            </div>
            <p className="line-clamp-2 break-keep text-body font-semibold [overflow-wrap:anywhere] sm:line-clamp-1">{row.title}</p>
            <time dateTime={row.updatedAt.toISOString()} className="text-xs text-muted-foreground">{formatDateTime(row.updatedAt)}</time>
          </div>
          <FeedbackStatusBadge status={row.status} inbox={inbox} /><ChevronRight aria-hidden className="size-4 shrink-0 text-muted-foreground" />
        </Link>
      </li>
    ))}
  </ul>;
}
