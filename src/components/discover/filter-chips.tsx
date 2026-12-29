"use client";

import Link from "next/link";
import { X } from "lucide-react";
import { createContext, useContext, type ReactNode } from "react";
import { useChoiceNavigation } from "@/components/layout/use-choice-navigation";
import { filterHref, parseSelectedTags, toggleTagHref } from "@/lib/discover";
import { cn } from "@/lib/utils";

type Filters = { basePath: string; params: Record<string, string> };
const Selection = createContext<(Filters & ReturnType<typeof useChoiceNavigation>) | null>(null);

function useSelection() {
  const filters = useContext(Selection);
  if (!filters) throw new Error("탐색 필터는 FilterPanel 안에서 사용해야 합니다.");
  return filters;
}

/** 목록은 서버에서 그린다. 기간·정렬·장르·태그 링크는 다음 조회 주소를 공유한다. */
export function FilterPanel({ basePath, params, className, children }: Filters & { className: string; children: ReactNode }) {
  const navigation = useChoiceNavigation();
  const { target } = navigation;
  const current = target ? Object.fromEntries(new URLSearchParams(target.slice(basePath.length))) : params;
  return (
    <Selection value={{ basePath, params: current, ...navigation }}>
      <div aria-busy={!!target} className={cn("relative", className)}>
        {target && (
          <span role="status" className="pointer-events-none absolute inset-x-0 -top-1 h-0.5 rounded-full bg-primary/60 motion-safe:animate-pulse">
            <span className="sr-only">작품을 불러오는 중</span>
          </span>
        )}
        {children}
      </div>
    </Selection>
  );
}

export function FilterChips({ name, options, rel, variant = "segmented", label }: {
  name: string;
  options: { value: string; label: string }[];
  rel?: string;
  variant?: "segmented" | "topics" | "chips" | "small";
  label: string;
}) {
  const { basePath, params, navigate } = useSelection();
  const current = params[name] ?? options[0].value;
  return (
    <div role="group" aria-label={label} className={cn(
      "flex gap-1.5",
      variant === "segmented" && "scrollbar-none w-fit max-w-full shrink-0 gap-0.5 overflow-x-auto rounded-full bg-muted p-1",
      variant === "topics" && "scrollbar-none max-w-full gap-2 overflow-x-auto",
      variant === "chips" && "scrollbar-none -mx-4 overflow-x-auto px-4 sm:-mx-6 sm:px-6",
      variant === "small" && "flex-wrap",
    )}>
      {options.map((option, i) => {
        const active = current === option.value;
        const href = filterHref(basePath, params, name, i === 0 ? null : option.value);
        return (
          <Link key={option.value} href={href} prefetch={false} rel={rel} scroll={false}
            onNavigate={navigate(href, active)} aria-current={active ? "true" : undefined}
            className={cn(
              "shrink-0 rounded-full font-medium text-muted-foreground hover:text-foreground",
              variant === "segmented" ? cn(
                "px-3 py-1.5 text-xs lg:px-3.5 lg:text-[13px]",
                active && "bg-background text-foreground shadow-sm",
              ) : cn(
                "border border-border px-3.5 py-1.5 text-sm",
                variant === "small" && "px-3 text-xs",
                variant === "topics" && "inline-flex min-h-10 items-center border-border/70 bg-card text-[13px] hover:text-primary",
                active && "border-primary/50 bg-primary/10 text-primary",
              ),
            )}>
            {option.label}
          </Link>
        );
      })}
    </div>
  );
}

export function TopicLinks({ topics }: { topics: string[] }) {
  if (!topics.length) return null;
  return <FilterChips variant="topics" label="소재" rel="nofollow" name="tag"
    options={[{ value: "", label: "전체 소재" }, ...topics.map(value => ({ value, label: "#" + value }))]} />;
}

export function TagChip({ name, count, primary }: { name: string; count?: number; primary?: boolean }) {
  const { params, navigate } = useSelection();
  const selected = parseSelectedTags(params.selected);
  const href = toggleTagHref(selected, name, params.sort);
  return (
    <Link href={href} rel="nofollow" prefetch={false} scroll={false} onNavigate={navigate(href, false)}
      aria-pressed={selected.includes(name)}
      className={cn(
        "rounded-full border border-border/70 bg-card px-3.5 py-1.5 text-sm shadow-[0_1px_2px_rgb(0_0_0/0.03)] hover:text-primary",
        primary && "font-medium",
        "aria-pressed:border-primary/60 aria-pressed:bg-primary/10 aria-pressed:text-primary aria-pressed:shadow-none",
      )}>
      #{name}
      {count !== undefined && <span className="ml-1 text-xs text-muted-foreground/70">{count}</span>}
    </Link>
  );
}

export function SelectedTags() {
  const { params, navigate } = useSelection();
  const selected = parseSelectedTags(params.selected);
  return (
    <div className="flex flex-wrap items-center gap-2">
      <h2 className="mr-1 text-base font-bold tracking-tight lg:text-xl">선택한 태그</h2>
      {selected.map(name => {
        const href = toggleTagHref(selected, name, params.sort);
        return (
          <Link key={name} href={href} rel="nofollow" prefetch={false} scroll={false} onNavigate={navigate(href, false)}
            className="flex items-center gap-1 rounded-full bg-primary/10 px-3 py-1.5 text-sm font-medium text-primary hover:bg-primary/15"
            aria-label={name + " 선택 해제"}>
            #{name}
            <X className="size-3.5" />
          </Link>
        );
      })}
      <Link href="/tags" onNavigate={navigate("/tags", !selected.length)} className="ml-auto text-xs text-muted-foreground hover:text-foreground lg:text-sm">
        모두 해제
      </Link>
    </div>
  );
}
