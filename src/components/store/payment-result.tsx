import type { ReactNode } from "react";
import Link from "next/link";
import { CheckCircle2, XCircle } from "lucide-react";
import type { CheckoutReturn } from "@/components/chat/checkout-reading";
import { StoreReturnLink } from "./store-return-link";
import { ReturnToRoom } from "./return-to-room";
import { CARD } from "@/components/home/home-sections";
import { PageHeader } from "@/components/layout/page-header";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";

/**
 * 결과 화면이 함께 쓰는 틀: 표시(아이콘·사진), 제목, 한 줄 설명, 내용, 다음 할 일 버튼 하나와 보조 하나.
 * 결제 결과·카드 등록·친구 초대·대화 시작 만료가 쓴다. PageFrame width="read" 안에 둔다.
 */
export function ResultBody({ media, title, description, children, actions }: {
  media?: ReactNode;
  title: ReactNode;
  description?: ReactNode;
  children?: ReactNode;
  /** size="cta" 버튼. 채운 버튼은 하나만 둔다 */
  actions?: ReactNode;
}) {
  return (
    <section className="flex flex-col gap-4 pt-2">
      {media}
      <PageHeader title={title} description={description} />
      {children}
      {actions && <div className="flex flex-col gap-2 sm:flex-row">{actions}</div>}
    </section>
  );
}

/** 결제 결과 (성공·실패·카드 등록 공용) */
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
    <ResultBody
      media={<Icon aria-hidden className={cn("size-10", ok ? "text-primary" : "text-destructive")} />}
      title={title}
      description={description}
      actions={actions.map((a) => a.checkout ? (
        <ReturnToRoom key={a.href} checkout={a.checkout} href={a.href} label={a.label} />
      ) : (
        // 세로로 쌓일 때 flex-1(기준 0)이면 높이가 글자만큼 줄어들어, 가로로 놓일 때만 너비를 나눈다.
        <Button key={a.href + a.label} asChild size="cta" variant={a.primary ? "default" : "outline"} className="sm:flex-1">
          {a.back ? <StoreReturnLink fallback={{ href: a.href, label: a.label }} /> : <Link href={a.href}>{a.label}</Link>}
        </Button>
      ))}
    >
      {children}
    </ResultBody>
  );
}

export function ResultRows({ rows }: { rows: { label: string; value: ReactNode }[] }) {
  return (
    <dl className={cn("flex w-full flex-col divide-y divide-border/60 rounded-card text-sm", CARD)}>
      {rows.map((r) => (
        <div key={r.label} className="flex items-center justify-between gap-3 px-4 py-3">
          <dt className="shrink-0 text-muted-foreground">{r.label}</dt>
          <dd className="min-w-0 text-right font-medium tabular-nums [overflow-wrap:anywhere]">{r.value}</dd>
        </div>
      ))}
    </dl>
  );
}

export function PaymentResultSkeleton() {
  return (
    <div className="flex flex-col gap-4 pt-2" aria-busy>
      <Skeleton className="size-10 rounded-full" />
      <Skeleton className="h-8 w-48" />
      <Skeleton className="h-4 w-56" />
      <Skeleton className="h-28 w-full rounded-card" />
      <Skeleton className="h-12 w-full rounded-full" />
    </div>
  );
}
