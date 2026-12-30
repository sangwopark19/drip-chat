import { Suspense } from "react";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { PageFrame } from "@/components/layout/page-header";
import { findPolicy, findPreviousPolicy, PREVIOUS_POLICY_SLUGS } from "@/components/legal/policies";
import { PolicyDocument } from "@/components/legal/policy-document";
import { Skeleton } from "@/components/ui/skeleton";

/**
 * 개정 전 문서(이전 버전 기록). 개정본을 공지 기간에 미리 올릴 때에는 시행일 전에 지금 적용되는 내용을 여기서 볼 수 있다.
 * 개정 전 문서도 정적 문서라 빌드 때 모두 미리 만든다.
 */
export function generateStaticParams() {
  return PREVIOUS_POLICY_SLUGS.map((slug) => ({ slug }));
}

export async function generateMetadata({ params }: PageProps<"/policy/[slug]/previous">): Promise<Metadata> {
  const policy = findPreviousPolicy((await params).slug);
  return {
    title: policy ? `${policy.title} (개정 전)` : "운영 정책",
    description: policy?.summary,
    // 검색에는 지금 문서(/policy/[slug])만 나오게 한다.
    robots: { index: false },
  };
}

export default function PreviousPolicyPage({ params }: PageProps<"/policy/[slug]/previous">) {
  return (
    <PageFrame width="read">
      <Suspense fallback={<Skeleton className="h-96 w-full rounded-card" />}>
        <PreviousPolicyContent params={params} />
      </Suspense>
    </PageFrame>
  );
}

async function PreviousPolicyContent({ params }: { params: PageProps<"/policy/[slug]/previous">["params"] }) {
  const { slug } = await params;
  const previous = findPreviousPolicy(slug);
  const current = findPolicy(slug);
  if (!previous || !current) notFound();
  return <PolicyDocument policy={previous} replacedBy={current} />;
}
