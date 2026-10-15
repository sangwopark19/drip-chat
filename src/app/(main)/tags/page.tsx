import { Suspense } from "react";
import Link from "next/link";
import type { Metadata } from "next";
import { connection } from "next/server";
import { DiscoverTabs } from "@/components/discover/discover-tabs";
import { Skeleton } from "@/components/ui/skeleton";
import { popularTags } from "@/lib/queries/characters";

export const metadata: Metadata = { title: "태그" };

export default function TagsPage() {
  return (
    <div className="mx-auto flex w-full max-w-6xl flex-col gap-5 px-4 py-5 sm:px-6">
      <DiscoverTabs />
      <h1 className="text-xl font-bold">인기 태그</h1>
      <Suspense fallback={<Skeleton className="h-40 w-full rounded-xl" />}>
        <TagCloud />
      </Suspense>
    </div>
  );
}

async function TagCloud() {
  await connection();
  const tags = await popularTags(80);
  return (
    <div className="flex flex-wrap gap-2 pb-10">
      {tags.map((t) => (
        <Link
          key={t.name}
          href={`/tags/${encodeURIComponent(t.name)}`}
          className="rounded-full border border-border bg-card px-4 py-2 text-sm hover:border-primary/50"
        >
          #{t.name} <span className="ml-1 text-xs text-muted-foreground">{t.count}</span>
        </Link>
      ))}
    </div>
  );
}
