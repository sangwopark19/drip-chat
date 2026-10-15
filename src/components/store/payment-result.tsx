import type { ReactNode } from "react";
import Link from "next/link";
import { CheckCircle2, XCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";

/** 결제 결과 카드 (성공·실패 공용) */
export function PaymentResult({
  ok,
  title,
  description,
  children,
  actions,
}: {
  ok: boolean;
  title: string;
  description?: ReactNode;
  children?: ReactNode;
  actions: { href: string; label: string; primary?: boolean }[];
}) {
  const Icon = ok ? CheckCircle2 : XCircle;
  return (
    <section className="flex flex-col items-center gap-5 rounded-3xl border border-border/70 bg-card p-6 text-center sm:p-8">
      <span
        className={cn(
          "flex size-14 items-center justify-center rounded-full",
          ok ? "bg-brand text-white shadow-lg shadow-primary/25" : "bg-rose-500/15 text-rose-400",
        )}
      >
        <Icon className="size-7" />
      </span>
      <div className="flex flex-col gap-1.5">
        <h1 className="text-lg font-bold">{title}</h1>
        {description && <p className="text-sm leading-relaxed text-muted-foreground">{description}</p>}
      </div>
      {children}
      <div className="flex w-full flex-col gap-2 sm:flex-row">
        {actions.map((a) => (
          <Button
            key={a.href + a.label}
            asChild
            variant={a.primary ? "default" : "outline"}
            className={cn("h-10 flex-1 rounded-xl font-semibold", a.primary && "bg-brand text-white")}
          >
            <Link href={a.href}>{a.label}</Link>
          </Button>
        ))}
      </div>
    </section>
  );
}

export function ResultRows({ rows }: { rows: { label: string; value: ReactNode }[] }) {
  return (
    <dl className="flex w-full flex-col divide-y divide-border/70 rounded-2xl border border-border/70 text-sm">
      {rows.map((r) => (
        <div key={r.label} className="flex items-center justify-between gap-3 px-4 py-2.5">
          <dt className="text-muted-foreground">{r.label}</dt>
          <dd className="min-w-0 truncate text-right font-medium tabular-nums">{r.value}</dd>
        </div>
      ))}
    </dl>
  );
}

export function PaymentResultSkeleton() {
  return (
    <div className="flex flex-col items-center gap-5 rounded-3xl border border-border/70 bg-card p-8" aria-busy>
      <Skeleton className="size-14 rounded-full" />
      <Skeleton className="h-6 w-40" />
      <Skeleton className="h-4 w-56" />
      <Skeleton className="h-28 w-full rounded-2xl" />
      <Skeleton className="h-10 w-full rounded-xl" />
    </div>
  );
}
