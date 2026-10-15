import Link from "next/link";
import type { LucideIcon } from "lucide-react";
import { ChevronRight } from "lucide-react";

export type QuickLink = { href: string; label: string; hint?: string; icon: LucideIcon; external?: boolean };

/** 마이페이지 메뉴 목록 (섹션 안에서 리스트형으로) */
export function QuickLinks({ links }: { links: QuickLink[] }) {
  return (
    <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
      {links.map(({ href, label, hint, icon: Icon, external }) => {
        const body = (
          <>
            <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-primary/12 text-primary">
              <Icon className="size-[18px]" />
            </span>
            <span className="flex min-w-0 flex-1 flex-col">
              <span className="truncate text-sm font-medium">{label}</span>
              {hint && <span className="truncate text-xs text-muted-foreground">{hint}</span>}
            </span>
            <ChevronRight className="size-4 text-muted-foreground transition group-hover:translate-x-0.5 group-hover:text-foreground" />
          </>
        );
        const className =
          "group flex items-center gap-3 rounded-xl border bg-muted/30 p-3 transition-colors hover:border-primary/40 hover:bg-muted/60";
        return external ? (
          <a key={href} href={href} className={className}>
            {body}
          </a>
        ) : (
          <Link key={href} href={href} className={className}>
            {body}
          </Link>
        );
      })}
    </div>
  );
}
