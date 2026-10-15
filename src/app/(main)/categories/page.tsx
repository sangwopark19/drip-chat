import { Suspense } from "react";
import Link from "next/link";
import type { Metadata } from "next";
import { DiscoverTabs } from "@/components/discover/discover-tabs";
import { Skeleton } from "@/components/ui/skeleton";
import { categoryStats } from "@/lib/queries/characters";
import { getCurrentUser } from "@/lib/session";

export const metadata: Metadata = { title: "카테고리" };

export default function CategoriesPage() {
  return (
    <div className="mx-auto flex w-full max-w-6xl flex-col gap-5 px-4 py-5 sm:px-6">
      <DiscoverTabs />
      <h1 className="text-xl font-bold">카테고리</h1>
      <Suspense
        fallback={
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
            {Array.from({ length: 10 }, (_, i) => (
              <Skeleton key={i} className="aspect-[4/3] rounded-xl" />
            ))}
          </div>
        }
      >
        <CategoryGrid />
      </Suspense>
    </div>
  );
}

async function CategoryGrid() {
  const rows = await categoryStats(await getCurrentUser());
  return (
    <div className="grid grid-cols-2 gap-3 pb-10 sm:grid-cols-3 lg:grid-cols-5">
      {rows.map((c) => (
        <Link key={c.id} href={`/category/${c.id}`} className="group relative aspect-[4/3] overflow-hidden rounded-xl bg-muted">
          {c.cover && (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={c.cover} alt="" className="absolute inset-0 size-full object-cover opacity-70 transition group-hover:scale-105" />
          )}
          <div className="absolute inset-0 bg-gradient-to-t from-black/80 to-black/10" />
          <div className="absolute bottom-3 left-3">
            <p className="font-bold text-white">{c.name}</p>
            <p className="text-xs text-white/70">캐릭터 {c.count}개</p>
          </div>
        </Link>
      ))}
    </div>
  );
}
