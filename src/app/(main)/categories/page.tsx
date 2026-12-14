import { Suspense } from "react";
import Link from "next/link";
import type { Metadata } from "next";
import { DiscoverTabs } from "@/components/discover/discover-tabs";
import { TabHeader } from "@/components/discover/tab-board";
import { homeSerif } from "@/lib/fonts";
import { categoryStats } from "@/lib/queries/characters";
import { getCurrentUser } from "@/lib/session";
import { cn } from "@/lib/utils";

export const metadata: Metadata = { title: "카테고리" };

/*
 * 카테고리 목록. 홈 표지 카드와 같은 결(둥근 모서리·옅은 테두리·그림자)의 가로 표지 아래에
 * 명조 이름과 캐릭터 수를 둔다. 표지는 카테고리에서 대화가 가장 많은 캐릭터의 대표 이미지다.
 */

const GRID = "grid grid-cols-2 gap-x-3 gap-y-6 sm:grid-cols-3 lg:grid-cols-4 lg:gap-x-5 lg:gap-y-9";
const COVER = "aspect-[4/3] overflow-hidden rounded-xl border border-black/5 bg-muted shadow-sm lg:rounded-[20px]";

export default function CategoriesPage() {
  return (
    <div className={cn(homeSerif.variable, "mx-auto flex w-full max-w-6xl flex-col gap-5 px-4 py-5 sm:px-6")}>
      <DiscoverTabs />
      <div className="flex flex-col gap-6 pb-10 lg:gap-8">
        <TabHeader title="카테고리" />
        <Suspense fallback={<CategoryGridSkeleton />}>
          <CategoryGrid />
        </Suspense>
      </div>
    </div>
  );
}

async function CategoryGrid() {
  const rows = await categoryStats(await getCurrentUser());
  return (
    <ul className={GRID}>
      {rows.map((c) => (
        <li key={c.id} className="min-w-0">
          <Link href={`/category/${c.id}`} className="group flex min-w-0 flex-col">
            <div className={cn(COVER, "transition group-hover:shadow-md")}>
              {c.cover && (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={c.cover}
                  alt=""
                  loading="lazy"
                  className="size-full object-cover object-[50%_25%] transition duration-300 group-hover:scale-[1.04]"
                />
              )}
            </div>
            <p className="mt-2.5 truncate font-serif text-[15px] font-bold tracking-tight transition group-hover:text-primary lg:mt-3.5 lg:text-lg">
              {c.name}
            </p>
            <p className="mt-0.5 text-xs text-muted-foreground lg:text-[13px]">캐릭터 {c.count}개</p>
          </Link>
        </li>
      ))}
    </ul>
  );
}

function CategoryGridSkeleton() {
  return (
    <div className={GRID}>
      {Array.from({ length: 12 }, (_, i) => (
        <div key={i} className="flex flex-col gap-2.5">
          <div className={cn(COVER, "animate-pulse border-transparent shadow-none")} />
          <div className="h-4 w-2/3 animate-pulse rounded bg-muted" />
          <div className="h-3 w-1/3 animate-pulse rounded bg-muted" />
        </div>
      ))}
    </div>
  );
}
