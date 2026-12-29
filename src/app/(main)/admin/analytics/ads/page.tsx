import type { Metadata } from "next";
import { AdReport } from "./report";

export const metadata: Metadata = { title: "광고 연결 가입 · 광고비" };

export default function AdConversionsPage({ searchParams }: PageProps<"/admin/analytics/ads">) {
  return <AdReport view="tracked" searchParams={searchParams} />;
}
