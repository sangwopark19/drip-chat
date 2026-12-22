import { Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { ArrowUpRight } from "lucide-react";
import { HomeLineupEditor } from "@/components/admin/home-lineup-editor";
import { AdminHeader, AdminSkeleton } from "@/components/admin/ui";
import { leadWorks } from "@/components/home/first-shelves";
import { Button } from "@/components/ui/button";
import { HOME_PAGE_SIZE } from "@/lib/discover";
import { lineupCatalog, readHomeLineups } from "@/lib/queries/home-lineup";
import { homeSources } from "@/lib/queries/home-sources";
import { requireAdmin } from "@/lib/session";

export const metadata: Metadata = { title: "홈 캐릭터 관리" };

export default function AdminHomeLineupPage() {
  return (
    <>
      <AdminHeader title="홈 캐릭터" description="영역마다 작품과 순서를 따로 정할 수 있어요. 변경 저장은 지금 보고 있는 영역에만 적용돼요."
        action={<Button variant="outline" asChild><Link href="/" target="_blank" rel="noopener">현재 홈 보기 <ArrowUpRight /></Link></Button>} />
      <Suspense fallback={<AdminSkeleton rows={4} />}>
        <Editor />
      </Suspense>
    </>
  );
}

async function Editor() {
  const admin = await requireAdmin();
  const [lineups, catalog, { candidates }] = await Promise.all([
    readHomeLineups(), lineupCatalog(admin), homeSources(new Date()),
  ]);

  // 자동 편성도 실제 홈의 제작자별 대표 표지에서 바로 편집을 시작한다.
  function promotion(area: "christmas" | "boost") {
    const allowed = new Set(candidates[area]);
    const pool = catalog.filter(item => allowed.has(item.id));
    if (area === "christmas") pool.sort((a, b) => b.chatCount - a.chatCount);
    const available = pool.filter(item => !lineups.home.later.includes(item.id));
    const leads = leadWorks(available)?.leads ?? available;
    const opening = leads.slice(0, HOME_PAGE_SIZE).map(item => item.id);
    const ids = pool.map(item => item.id);
    const later = ids.filter(id => !opening.includes(id));
    return { ids, automatic: { opening, later } };
  }

  const items = catalog.map(({ id, name, creatorName, tagline, imageUrl, isAdult }) =>
    ({ id, name, creatorName, tagline, imageUrl, isAdult }));
  return <HomeLineupEditor initial={lineups} catalog={items}
    promotions={{ christmas: promotion("christmas"), boost: promotion("boost") }} />;
}
