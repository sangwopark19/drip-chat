import Link from "next/link";
import { Suspense } from "react";
import { AdminHeader, AdminSkeleton } from "@/components/admin/ui";
import { CoverReviewer } from "@/components/admin/cover-reviewer";
import { canSeeAdult, requireAdmin } from "@/lib/session";
import { coverReviewList } from "@/lib/queries/public-covers";

export default function ReviewPage() {
  return (
    <>
      <AdminHeader title="공개 표지 심사" description="인증 전 웹 홈과 상세에 보이는 표지·제목·소개를 확인해요. 제목이나 표지가 바뀌면 다시 심사해야 해요." />
      <Suspense fallback={<AdminSkeleton rows={4} />}><ReviewList /></Suspense>
    </>
  );
}

async function ReviewList() {
  const admin = await requireAdmin();
  if (!admin.adultContentVisible) return <p>현재 콘텐츠 노출 설정에서 사용할 수 없어요.</p>;
  if (!canSeeAdult(admin)) return <Link href="/settings/safety" className="underline">성인 인증 후 성인작 보기를 켜 주세요.</Link>;
  const works = await coverReviewList(admin);
  if (!works.length) return <p>심사할 작품이 없어요.</p>;
  return (
    <div className="grid gap-5 xl:grid-cols-2">
      {works.map(work => <CoverReviewer key={work.id + work.stamp + work.intro} work={work} />)}
    </div>
  );
}
