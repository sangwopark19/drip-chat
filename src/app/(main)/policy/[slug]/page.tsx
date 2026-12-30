import { Suspense } from "react";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { PageFrame } from "@/components/layout/page-header";
import { AnalyticsSettings } from "@/components/legal/analytics-settings";
import { findPolicy, POLICY_SLUGS } from "@/components/legal/policies";
import { PolicyDocument } from "@/components/legal/policy-document";
import { Skeleton } from "@/components/ui/skeleton";

/** 정책 문서는 정적 문서라 빌드 때 모두 미리 만든다. */
export function generateStaticParams() {
  return POLICY_SLUGS.map((slug) => ({ slug }));
}

export async function generateMetadata({ params }: PageProps<"/policy/[slug]">): Promise<Metadata> {
  const policy = findPolicy((await params).slug);
  return policy ? { title: policy.title, description: policy.summary } : { title: "운영 정책" };
}

export default function PolicyPage({ params }: PageProps<"/policy/[slug]">) {
  return (
    <PageFrame width="read">
      <Suspense fallback={<Skeleton className="h-96 w-full rounded-card" />}>
        <PolicyContent params={params} />
      </Suspense>
    </PageFrame>
  );
}

async function PolicyContent({ params }: { params: PageProps<"/policy/[slug]">["params"] }) {
  const policy = findPolicy((await params).slug);
  if (!policy) notFound();
  return (
    <>
      <PolicyDocument policy={policy} />
      {policy.slug === "cookies" && (
        <div className="mt-3">
          <AnalyticsSettings className="sm:p-5" />
        </div>
      )}
    </>
  );
}
