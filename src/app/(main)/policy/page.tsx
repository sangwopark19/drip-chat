import type { Metadata } from "next";
import Link from "next/link";
import { ChevronRight } from "lucide-react";
import { effectiveDateLabel, POLICIES } from "@/components/legal/policies";

export const metadata: Metadata = { title: "운영 정책" };

export default function PolicyIndexPage() {
  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-5 px-[var(--catalog-gutter)] py-6 sm:py-10">
      <div className="flex flex-col gap-1">
        <h1 className="text-2xl font-bold tracking-tight lg:text-3xl">운영 정책</h1>
        <p className="text-sm text-muted-foreground">
          서비스를 이용할 때 알아 두어야 할 약관과 정책이에요.
        </p>
      </div>
      <ul className="flex flex-col overflow-hidden rounded-2xl border border-border/70 bg-card">
        {POLICIES.map((p) => (
          <li key={p.slug} className="border-b border-border/60 last:border-b-0">
            <Link href={`/policy/${p.slug}`} className="group flex items-center gap-3 px-4 py-3.5 hover:bg-muted/40">
              <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                <span className="text-sm font-semibold">{p.title}</span>
                <span className="text-xs leading-relaxed text-muted-foreground">{p.summary}</span>
                <span className="text-[11px] text-muted-foreground/80">시행일 {effectiveDateLabel(p.effectiveDate)}</span>
              </span>
              <ChevronRight className="size-4 shrink-0 text-muted-foreground transition group-hover:translate-x-0.5" />
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}
