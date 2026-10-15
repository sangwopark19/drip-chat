import type { ReactNode } from "react";
import Link from "next/link";
import { ChevronLeft, ChevronRight, Search } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";

/*
 * 관리자 화면 공용 표시 컴포넌트 (서버 컴포넌트에서 바로 쓴다).
 */

export function AdminHeader({ title, description, action }: { title: string; description?: ReactNode; action?: ReactNode }) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-3">
      <div className="flex min-w-0 flex-col gap-1">
        <p className="text-xs font-semibold text-primary">관리자</p>
        <h1 className="text-xl font-bold">{title}</h1>
        {description && <p className="text-sm leading-relaxed text-muted-foreground">{description}</p>}
      </div>
      {action}
    </div>
  );
}

export function AdminSection({
  title,
  description,
  action,
  className,
  children,
}: {
  title?: ReactNode;
  description?: ReactNode;
  action?: ReactNode;
  className?: string;
  children: ReactNode;
}) {
  return (
    <section className={cn("flex flex-col gap-3", className)}>
      {(title || action) && (
        <div className="flex flex-wrap items-end justify-between gap-2">
          <div className="flex min-w-0 flex-col gap-0.5">
            {title && <h2 className="text-base font-semibold">{title}</h2>}
            {description && <p className="text-sm text-muted-foreground">{description}</p>}
          </div>
          {action}
        </div>
      )}
      {children}
    </section>
  );
}

export function Panel({ className, children }: { className?: string; children: ReactNode }) {
  return <div className={cn("rounded-2xl border border-border/70 bg-card p-4 sm:p-5", className)}>{children}</div>;
}

/** 가로 스크롤되는 표 틀 (모바일에서 표가 잘리지 않게) */
export function TableFrame({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={cn("overflow-hidden rounded-2xl border border-border/70 bg-card", className)}>{children}</div>;
}

export function StatCard({
  label,
  value,
  sub,
  href,
  tone = "default",
}: {
  label: string;
  value: ReactNode;
  sub?: ReactNode;
  href?: string;
  tone?: "default" | "warn";
}) {
  const body = (
    <div
      className={cn(
        "flex h-full flex-col gap-1 rounded-2xl border border-border/70 bg-card p-4 transition-colors",
        href && "hover:border-primary/40",
        tone === "warn" && "border-amber-400/40 bg-amber-400/[0.06]",
      )}
    >
      <span className="text-xs text-muted-foreground">{label}</span>
      <span className="text-xl font-bold tabular-nums">{value}</span>
      {sub && <span className="text-xs text-muted-foreground">{sub}</span>}
    </div>
  );
  return href ? (
    <Link href={href} className="block">
      {body}
    </Link>
  ) : (
    body
  );
}

const PILL_TONES = {
  default: "bg-muted text-muted-foreground",
  primary: "bg-primary/15 text-primary",
  success: "bg-emerald-400/15 text-emerald-400",
  warn: "bg-amber-400/15 text-amber-400",
  danger: "bg-rose-500/15 text-rose-400",
  info: "bg-sky-400/15 text-sky-400",
} as const;

export type PillTone = keyof typeof PILL_TONES;

export function Pill({ tone = "default", children, className }: { tone?: PillTone; children: ReactNode; className?: string }) {
  return (
    <span className={cn("inline-flex h-5 shrink-0 items-center rounded-full px-2 text-[11px] font-medium whitespace-nowrap", PILL_TONES[tone], className)}>
      {children}
    </span>
  );
}

export function EmptyState({ children }: { children: ReactNode }) {
  return <p className="rounded-2xl border border-dashed p-10 text-center text-sm text-muted-foreground">{children}</p>;
}

/** 필터 칩 (링크) */
export function FilterChips({ items }: { items: { label: string; href: string; active: boolean; count?: number }[] }) {
  return (
    <div className="-mx-1 flex gap-1.5 overflow-x-auto px-1 pb-1 scrollbar-none">
      {items.map((item) => (
        <Link
          key={item.href}
          href={item.href}
          className={cn(
            "flex h-8 shrink-0 items-center gap-1 rounded-full border px-3 text-[13px] font-medium transition-colors",
            item.active ? "border-primary/50 bg-primary/15 text-foreground" : "border-border/70 text-muted-foreground hover:text-foreground",
          )}
        >
          {item.label}
          {item.count !== undefined && item.count > 0 && <span className="text-xs tabular-nums text-primary">{item.count}</span>}
        </Link>
      ))}
    </div>
  );
}

/** GET 검색 폼. hidden으로 다른 필터를 유지한다 */
export function SearchBox({
  action,
  q,
  placeholder,
  hidden = {},
}: {
  action: string;
  q: string;
  placeholder: string;
  hidden?: Record<string, string>;
}) {
  return (
    <form action={action} className="flex w-full gap-2 sm:max-w-md">
      {Object.entries(hidden).map(([k, v]) => (v ? <input key={k} type="hidden" name={k} value={v} /> : null))}
      <div className="relative flex-1">
        <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
        <Input name="q" defaultValue={q} placeholder={placeholder} className="h-9 rounded-xl pl-9" />
      </div>
      <Button type="submit" variant="outline" className="h-9 rounded-xl px-3.5">
        검색
      </Button>
    </form>
  );
}

/** 이전/다음 페이지 */
export function Pager({ page, hasNext, href }: { page: number; hasNext: boolean; href: (page: number) => string }) {
  if (page === 1 && !hasNext) return null;
  return (
    <div className="flex items-center justify-center gap-2">
      {page > 1 ? (
        <Button asChild variant="outline" size="sm" className="rounded-lg">
          <Link href={href(page - 1)}>
            <ChevronLeft /> 이전
          </Link>
        </Button>
      ) : (
        <Button variant="outline" size="sm" className="rounded-lg" disabled>
          <ChevronLeft /> 이전
        </Button>
      )}
      <span className="min-w-12 text-center text-sm tabular-nums text-muted-foreground">{page}쪽</span>
      {hasNext ? (
        <Button asChild variant="outline" size="sm" className="rounded-lg">
          <Link href={href(page + 1)}>
            다음 <ChevronRight />
          </Link>
        </Button>
      ) : (
        <Button variant="outline" size="sm" className="rounded-lg" disabled>
          다음 <ChevronRight />
        </Button>
      )}
    </div>
  );
}

/** 경로 + 검색 파라미터. 빈 값·기본값은 생략한다 */
export function adminHref(path: string, params: Record<string, string | number | undefined | null>) {
  const search = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) {
    if (v === undefined || v === null || v === "" || (k === "page" && Number(v) === 1)) continue;
    search.set(k, String(v));
  }
  const s = search.toString();
  return s ? `${path}?${s}` : path;
}

export function AdminSkeleton({ rows = 2 }: { rows?: number }) {
  return (
    <div className="flex flex-col gap-4">
      <Skeleton className="h-9 w-full max-w-md rounded-xl" />
      {Array.from({ length: rows }, (_, i) => (
        <Skeleton key={i} className="h-64 w-full rounded-2xl" />
      ))}
    </div>
  );
}

/** 표 셀 안에서 사용자 이름 + 이메일 (상세 링크) */
export function UserCell({ id, name, email }: { id: string; name: string; email?: string | null }) {
  return (
    <Link href={`/admin/users/${id}`} className="flex min-w-0 flex-col hover:underline">
      <span className="truncate font-medium">{name}</span>
      {email && <span className="truncate text-xs text-muted-foreground">{email}</span>}
    </Link>
  );
}
