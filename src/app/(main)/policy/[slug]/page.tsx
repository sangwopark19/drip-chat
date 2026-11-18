import { Suspense } from "react";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { CookieSettings } from "@/components/legal/cookie-consent";
import { findPolicy, POLICY_SLUGS, policyView } from "@/components/legal/policies";
import { PolicyDocument } from "@/components/legal/policy-document";
import { Skeleton } from "@/components/ui/skeleton";
import { isAdultContentVisible } from "@/lib/settings";

/**
 * 정책 문서 목록은 빌드 때 정한다. 본문은 요청 때 그리는데, 사이트가 성인 콘텐츠를 숨기는 중이면
 * 성인 관련 조항을 숨김 상태 문구로 바꿔 보여 주기 때문이다(policyView).
 */
export function generateStaticParams() {
  return POLICY_SLUGS.map((slug) => ({ slug }));
}

export async function generateMetadata({ params }: PageProps<"/policy/[slug]">): Promise<Metadata> {
  const policy = findPolicy((await params).slug);
  return policy ? { title: policy.title, description: policy.summary } : { title: "운영 정책" };
}

export default function PolicyPage({ params }: PageProps<"/policy/[slug]">) {
  return (
    <div className="mx-auto w-full max-w-3xl px-4 py-6 sm:px-6 sm:py-10">
      <Suspense fallback={<Skeleton className="h-96 w-full rounded-2xl" />}>
        <PolicyContent params={params} />
      </Suspense>
    </div>
  );
}

async function PolicyContent({ params }: { params: PageProps<"/policy/[slug]">["params"] }) {
  const [{ slug }, adultVisible] = await Promise.all([params, isAdultContentVisible()]);
  const policy = findPolicy(slug);
  if (!policy) notFound();
  return (
    <>
      <PolicyDocument policy={policyView(policy, adultVisible)} />
      {policy.slug === "cookies" && (
        <div className="mt-6">
          <CookieSettings />
        </div>
      )}
    </>
  );
}
