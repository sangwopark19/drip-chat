import type { ReactNode } from "react";
import Link from "next/link";
import { ChevronRight, type LucideIcon } from "lucide-react";
import { cn } from "@/lib/utils";

/** 모바일 우선 리스트형 메뉴 묶음 */
export function SettingsGroup({ title, children }: { title?: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-2">
      {title && <h2 className="px-1 text-xs font-semibold text-muted-foreground">{title}</h2>}
      <ul className="flex flex-col overflow-hidden rounded-2xl border border-border/70 bg-card">{children}</ul>
    </section>
  );
}

type RowProps = {
  icon: LucideIcon;
  label: string;
  hint?: ReactNode;
  /** 오른쪽 끝 값(상태 등) */
  value?: ReactNode;
  dot?: boolean;
  tone?: "default" | "danger";
};

function RowBody({ icon: Icon, label, hint, value, dot, tone = "default" }: RowProps) {
  return (
    <>
      <span
        className={cn(
          "flex size-9 shrink-0 items-center justify-center rounded-lg",
          tone === "danger" ? "bg-destructive/15 text-destructive" : "bg-primary/12 text-primary",
        )}
      >
        <Icon className="size-[18px]" />
      </span>
      <span className="flex min-w-0 flex-1 flex-col">
        <span className={cn("flex items-center gap-1.5 truncate text-sm font-medium", tone === "danger" && "text-destructive")}>
          {label}
          {dot && <span className="size-1.5 shrink-0 rounded-full bg-primary" aria-label="새 소식" />}
        </span>
        {hint && <span className="truncate text-xs text-muted-foreground">{hint}</span>}
      </span>
      {value && <span className="shrink-0 text-xs text-muted-foreground">{value}</span>}
    </>
  );
}

const rowClass = "flex min-h-14 w-full items-center gap-3 px-4 py-2.5 text-left";

export function SettingsLink({ href, external, ...props }: RowProps & { href: string; external?: boolean }) {
  return (
    <li className="border-b border-border/60 last:border-b-0">
      <Link
        href={href}
        target={external ? "_blank" : undefined}
        rel={external ? "noopener" : undefined}
        className={cn(rowClass, "group transition-colors hover:bg-muted/40")}
      >
        <RowBody {...props} />
        <ChevronRight className="size-4 shrink-0 text-muted-foreground transition group-hover:translate-x-0.5 group-hover:text-foreground" />
      </Link>
    </li>
  );
}

/** 링크가 아닌 정보 행 (버전 등) 또는 버튼을 담는 행 */
export function SettingsRow({ children, ...props }: RowProps & { children?: ReactNode }) {
  return (
    <li className="border-b border-border/60 last:border-b-0">
      <div className={rowClass}>
        <RowBody {...props} />
        {children}
      </div>
    </li>
  );
}
