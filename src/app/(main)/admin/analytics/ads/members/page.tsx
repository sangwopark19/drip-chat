import type { Metadata } from "next";
import { AdReport } from "../report";

export const metadata: Metadata = { title: "전체 가입 · 광고비" };

export default function MemberCostsPage({ searchParams }: PageProps<"/admin/analytics/ads/members">) {
  return <AdReport view="members" searchParams={searchParams} />;
}
