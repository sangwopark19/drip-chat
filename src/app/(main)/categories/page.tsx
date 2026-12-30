import { Suspense } from "react";
import type { Metadata } from "next";
import { PosterImage } from "@/components/character/poster-image";
import { DiscoverPage } from "@/components/discover/discover-tabs";
import { EmptyWorks } from "@/components/discover/section";
import { ProgressLink as Link } from "@/components/layout/intent-link";
import { categoryStats } from "@/lib/queries/characters";
import { getCurrentUser } from "@/lib/session";

export const metadata: Metadata = { title: "카테고리" };

const GRID = "grid grid-cols-2 gap-x-[var(--poster-gap)] gap-y-5 sm:grid-cols-3 lg:grid-cols-4 lg:gap-y-7";

/** 카테고리 목록. 볼 작품이 있는 칸만 둔다. 표지는 그 카테고리에서 대화가 가장 많은 작품의 것이다 */
export default function CategoriesPage() {
  return (
    <DiscoverPage>
      <div className="pt-3">
        <h1 className="sr-only">카테고리</h1>
        <Suspense fallback={<CategoryGridSkeleton />}>
          <CategoryGrid />
        </Suspense>
      </div>
    </DiscoverPage>
  );
}

async function CategoryGrid() {
  const rows = (await categoryStats(await getCurrentUser())).filter((c) => c.count > 0);
  if (!rows.length) return <EmptyWorks title="아직 작품이 있는 카테고리가 없어요" action={{ href: "/tags", label: "태그로 찾기" }} />;
  return (
    <ul className={GRID}>
      {rows.map((c, i) => (
        <li key={c.id} className="min-w-0">
          <Link href={`/category/${c.id}`} prefetch={false} className="group flex min-w-0 flex-col gap-2 rounded-poster">
            <span className="relative block aspect-[4/3] overflow-hidden rounded-poster bg-muted">
              <PosterImage src={c.cover} priority={i < 2} />
            </span>
            <span className="truncate text-name font-bold group-hover:text-primary">{c.name}</span>
          </Link>
        </li>
      ))}
    </ul>
  );
}

function CategoryGridSkeleton() {
  return (
    <div className={GRID}>
      {Array.from({ length: 8 }, (_, i) => (
        <div key={i} className="flex animate-pulse flex-col gap-2">
          <div className="aspect-[4/3] rounded-poster bg-muted" />
          <div className="h-4 w-2/3 rounded bg-muted" />
        </div>
      ))}
    </div>
  );
}
