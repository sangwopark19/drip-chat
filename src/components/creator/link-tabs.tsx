"use client";

import Link from "next/link";
import { useChoiceNavigation } from "@/components/layout/use-choice-navigation";
import { cn } from "@/lib/utils";

export type LinkTab = { value: string; label: string; href: string; count?: number };

/**
 * 주소(?tab=)로 바뀌는 탭. 서버가 선택된 탭만 그리므로 깊은 링크(알림 등)로 바로 열 수 있다.
 */
export function LinkTabs({ tabs, active, className }: { tabs: LinkTab[]; active: string; className?: string }) {
  const { target, navigate } = useChoiceNavigation({ replace: true });
  return (
    <nav aria-busy={!!target} aria-label="탭" className={cn("flex gap-1 border-b border-border/70", className)}>
      {tabs.map((t) => {
        const selected = target ? t.href === target : t.value === active;
        return (
          <Link
            key={t.value}
            href={t.href}
            onNavigate={navigate(t.href, selected)}
            scroll={false}
            replace
            aria-current={selected ? "page" : undefined}
            className={cn(
              "relative -mb-px flex min-h-11 min-w-0 items-center gap-1.5 border-b-2 px-1.5 text-sm font-medium transition-colors sm:px-3",
              selected ? "border-primary font-semibold text-primary" : "border-transparent text-muted-foreground hover:text-foreground",
            )}
          >
            <span className="truncate">{t.label}</span>
            {t.count !== undefined && <span className="text-xs tabular-nums text-muted-foreground">{t.count.toLocaleString()}</span>}
          </Link>
        );
      })}
    </nav>
  );
}
