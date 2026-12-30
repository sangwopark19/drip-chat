import type { ReactNode } from "react";
import Link from "next/link";
import { CheckCircle2, XCircle } from "lucide-react";
import type { CheckoutReturn } from "@/components/chat/checkout-reading";
import { StoreReturnLink } from "./store-return-link";
import { ReturnToRoom } from "./return-to-room";
import { CARD } from "@/components/home/home-sections";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { homeSerif } from "@/lib/fonts";
import { cn } from "@/lib/utils";

/** 결제 결과 카드 (성공·실패·카드 등록 공용). 상점과 같은 흰 카드에 제목만 명조로 둔다. */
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
  /** back: 충전하러 오기 전 화면이 이 탭에 남아 있으면 그리로 보낸다 */
  actions: { href: string; label: string; primary?: boolean; checkout?: CheckoutReturn; back?: boolean }[];
}) {
  const Icon = ok ? CheckCircle2 : XCircle;
  return (
    <section className={cn(homeSerif.variable, "flex flex-col items-center gap-5 rounded-3xl p-6 text-center sm:p-8", CARD)}>
      <span
        className={cn(
          "flex size-14 items-center justify-center rounded-full",
          ok ? "bg-brand text-white shadow-lg shadow-primary/25" : "bg-rose-500/15 text-rose-400",
        )}
      >
        <Icon className="size-7" />
      </span>
      <div className="flex flex-col gap-1.5">
        <h1 className="font-serif text-xl font-bold tracking-tight">{title}</h1>
        {description && <p className="text-sm leading-relaxed text-muted-foreground">{description}</p>}
      </div>
      {children}
      <div className="flex w-full flex-col gap-2 sm:flex-row">
        {actions.map((a) => a.checkout ? (
          <ReturnToRoom key={a.href} checkout={a.checkout} href={a.href} label={a.label} />
        ) : (
          <Button
            key={a.href + a.label}
            asChild
            variant={a.primary ? "default" : "outline"}
            // 세로로 쌓일 때 flex-1(기준 0)이면 높이가 글자만큼 줄어들어, 가로로 놓일 때만 너비를 나눈다.
            className={cn("h-11 rounded-xl font-semibold sm:flex-1", a.primary && "bg-brand text-white")}
          >
            {a.back ? <StoreReturnLink fallback={{ href: a.href, label: a.label }} /> : <Link href={a.href}>{a.label}</Link>}
          </Button>
        ))}
      </div>
    </section>
  );
}

export function ResultRows({ rows }: { rows: { label: string; value: ReactNode }[] }) {
  return (
    <dl className="flex w-full flex-col divide-y divide-border/60 rounded-2xl bg-muted/50 text-sm">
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
    <div className={cn("flex flex-col items-center gap-5 rounded-3xl p-8", CARD)} aria-busy>
      <Skeleton className="size-14 rounded-full" />
      <Skeleton className="h-6 w-40" />
      <Skeleton className="h-4 w-56" />
      <Skeleton className="h-28 w-full rounded-2xl" />
      <Skeleton className="h-10 w-full rounded-xl" />
    </div>
  );
}
