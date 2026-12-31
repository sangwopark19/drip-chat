import type { Metadata } from "next";
import Link from "next/link";
import { ChevronRight } from "lucide-react";
import { PageFrame, PageHeader } from "@/components/layout/page-header";
import { effectiveDateLabel, POLICIES } from "@/components/legal/policies";

export const metadata: Metadata = { title: "운영 정책" };

export default function PolicyIndexPage() {
  return (
    <PageFrame width="read">
      <PageHeader title="운영 정책" description="서비스를 이용할 때 알아 두어야 할 약관과 정책이에요." />
      <ul className="flex flex-col overflow-hidden rounded-card border border-border/70 bg-card">
        {POLICIES.map((p) => (
          <li key={p.slug} className="border-b border-border/60 last:border-b-0">
            <Link href={`/policy/${p.slug}`} className="group flex items-center gap-3 px-4 py-3.5 hover:bg-muted/40">
              <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                <span className="text-body font-semibold">{p.title}</span>
                <span className="text-sub break-keep text-muted-foreground">{p.summary}</span>
                <span className="text-label text-subtle">시행일 {effectiveDateLabel(p.effectiveDate)}</span>
              </span>
              <ChevronRight className="size-4 shrink-0 text-muted-foreground transition group-hover:translate-x-0.5" />
            </Link>
          </li>
        ))}
      </ul>
    </PageFrame>
  );
}
