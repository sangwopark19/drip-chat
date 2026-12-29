import type { ReactNode } from "react";
import { ProgressLink as Link } from "@/components/layout/intent-link";
import { ChevronRight, type LucideIcon } from "lucide-react";
import { cn } from "@/lib/utils";

/*
 * 설정 메뉴(/settings) 묶음. 마이페이지 메뉴(components/me/me-sections.tsx MenuGroup)와 같은 결로,
 * 묶음 제목 아래 상자 없는 줄을 가는 선으로 나누고 아이콘은 회색 한 톤으로 둔다.
 */
export function SettingsGroup({ title, children }: { title?: string; children: ReactNode }) {
  return (
    <section className="flex min-w-0 flex-col" aria-label={title}>
      {title && <h2 className="px-1 pb-1 text-base font-bold tracking-tight">{title}</h2>}
      <ul className="flex flex-col">{children}</ul>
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
      <Icon aria-hidden className={cn("size-[18px] shrink-0", tone === "danger" ? "text-destructive" : "text-muted-foreground")} />
      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className={cn("flex items-center gap-1.5 text-[15px] font-semibold", tone === "danger" && "text-destructive")}>
          {label}
          {dot && <span className="size-1.5 shrink-0 rounded-full bg-primary" aria-label="새 소식" />}
        </span>
        {hint && <span className="text-[13px] leading-relaxed text-muted-foreground">{hint}</span>}
      </span>
      {value && <span className="max-w-[38%] [overflow-wrap:anywhere] text-[13px] tabular-nums text-muted-foreground">{value}</span>}
    </>
  );
}

const rowClass = "flex min-h-14 w-full items-center gap-3 rounded-lg px-1 py-3.5 text-left";

export function SettingsLink({ href, external, ...props }: RowProps & { href: string; external?: boolean }) {
  return (
    <li className="border-b border-border/50 last:border-b-0">
      <Link
        href={href}
        target={external ? "_blank" : undefined}
        rel={external ? "noopener" : undefined}
        className={cn(rowClass, "group outline-none transition-colors hover:bg-foreground/[0.03] focus-visible:ring-2 focus-visible:ring-ring")}
      >
        <RowBody {...props} />
        <ChevronRight
          aria-hidden
          className="size-4 shrink-0 text-muted-foreground/70 transition group-hover:translate-x-0.5 group-hover:text-foreground"
        />
      </Link>
    </li>
  );
}
