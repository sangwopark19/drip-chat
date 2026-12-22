import { Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { ArrowUpRight } from "lucide-react";
import { HomeLineupEditor } from "@/components/admin/home-lineup-editor";
import { AdminHeader, AdminSkeleton } from "@/components/admin/ui";
import { Button } from "@/components/ui/button";
import { lineupCatalog, readHomeLineup } from "@/lib/queries/home-lineup";
import { requireAdmin } from "@/lib/session";

export const metadata: Metadata = { title: "홈 캐릭터 관리" };

export default function AdminHomeLineupPage() {
  return (
    <>
      <AdminHeader title="홈 캐릭터" description="홈 ‘전체’에서 먼저 보여 줄 작품을 고르세요. 저장하면 새로 여는 홈에 반영돼요."
        action={<Button variant="outline" asChild><Link href="/" target="_blank" rel="noopener">현재 홈 보기 <ArrowUpRight /></Link></Button>} />
      <Suspense fallback={<AdminSkeleton rows={4} />}>
        <Editor />
      </Suspense>
    </>
  );
}

async function Editor() {
  const admin = await requireAdmin();
  const [config, catalog] = await Promise.all([readHomeLineup(), lineupCatalog(admin)]);
  return <HomeLineupEditor key={config.revision ?? "initial"} initial={config} catalog={catalog} />;
}
