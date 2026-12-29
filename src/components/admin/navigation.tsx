"use client";

import Link, { useLinkStatus } from "next/link";
import { useRouter } from "next/navigation";
import { useOptimistic, useTransition, type ComponentProps } from "react";
import { useFormStatus } from "react-dom";
import { Search } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";

function Busy() {
  return <span role="status" className="pointer-events-none absolute inset-x-2 bottom-0 h-0.5 rounded-full bg-primary motion-safe:animate-pulse">
    <span className="sr-only">불러오는 중</span>
  </span>;
}

function LinkProgress() {
  return useLinkStatus().pending ? <Busy /> : null;
}

export function AdminLink({ children, className, ...props }: ComponentProps<typeof Link>) {
  return <Link {...props} className={cn("relative", className)}>{children}<LinkProgress /></Link>;
}

type Choice = { label: string; href: string; active: boolean; count?: number };

export function FilterChips({ items, variant = "chips", local = false, label }: {
  items: Choice[];
  variant?: "chips" | "period" | "tabs" | "views";
  local?: boolean;
  label?: string;
}) {
  const router = useRouter();
  const [, start] = useTransition();
  const [target, select] = useOptimistic<string | null>(null);
  const Container = label ? "nav" : "div";
  return (
    <Container aria-label={label} aria-busy={!!target} className={cn(
      variant === "chips" && "-mx-1 flex gap-1.5 overflow-x-auto px-1 pb-1 scrollbar-none",
      variant === "period" && "flex flex-wrap gap-1 sm:gap-1.5",
      variant === "tabs" && "flex gap-1 rounded-xl border border-border/70 bg-card p-1 sm:self-start",
      variant === "views" && "flex flex-wrap gap-x-5 gap-y-1 border-b",
    )}>
      {items.map(item => {
        const active = target ? target === item.href : item.active;
        return <Link key={item.href} href={item.href} prefetch={variant === "tabs" ? null : false}
          aria-current={active ? "page" : undefined}
          onNavigate={event => {
            event.preventDefault();
            if (target === item.href || (!target && item.href === location.pathname + location.search)) return;
            // 이미 내려온 집계의 표시 기준만 바꿀 때도 뒤로 가기와 주소 복사를 지원한다.
            if (local) return window.history.pushState(null, "", item.href);
            start(() => {
              select(item.href);
              router.push(item.href);
            });
          }}
          className={cn("relative shrink-0 font-medium whitespace-nowrap", target === item.href && "cursor-progress",
            variant === "views" ? cn("-mb-px border-b-2 px-1 pb-2 text-sm font-semibold",
              active ? "border-primary text-primary" : "border-transparent text-muted-foreground hover:text-foreground")
            : variant === "tabs" ? cn("flex h-8 flex-1 items-center justify-center rounded-lg px-3 text-[13px] sm:flex-none",
              active ? "bg-accent text-foreground" : "text-muted-foreground hover:text-foreground")
            : cn("flex h-8 items-center gap-1.5 rounded-full border px-3 text-[13px]",
              variant === "period" && "px-2 text-xs sm:px-3 sm:text-[13px]",
              active ? "border-primary/50 bg-primary/15 text-foreground" : "border-border/70 text-muted-foreground hover:text-foreground"),
          )}>
          {item.label}
          {item.count !== undefined && item.count > 0 && <span className="text-xs tabular-nums text-primary">{item.count}</span>}
          {target === item.href && <Busy />}
        </Link>;
      })}
    </Container>
  );
}

export function SearchBox({ action, q, placeholder, hidden = {} }: {
  action: string; q: string; placeholder: string; hidden?: Record<string, string>;
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  return (
    <form action={action} className="flex w-full gap-2 sm:max-w-md" aria-busy={pending} onSubmit={event => {
      event.preventDefault();
      if (pending) return;
      const search = new URLSearchParams();
      new FormData(event.currentTarget).forEach((v, k) => search.append(k, String(v)));
      start(() => router.push(action + "?" + search));
    }}>
      {Object.entries(hidden).map(([k, v]) => v ? <input key={k} type="hidden" name={k} value={v} /> : null)}
      <div className="relative flex-1">
        <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
        <Input key={q} name="q" defaultValue={q} placeholder={placeholder} className="h-9 w-full rounded-xl pl-9" />
      </div>
      <Button type="submit" variant="outline" disabled={pending} className="h-9 rounded-xl px-3.5">
        {pending ? "검색 중…" : "검색"}
      </Button>
    </form>
  );
}

export function AdminSubmit({ children, className }: { children: React.ReactNode; className: string }) {
  const { pending } = useFormStatus();
  return <button type="submit" disabled={pending} aria-busy={pending} className={cn(className, "disabled:cursor-progress disabled:opacity-60")}>
    {pending ? "처리 중…" : children}
  </button>;
}
