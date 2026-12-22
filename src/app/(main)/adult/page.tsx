import { Suspense, type ReactNode } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import type { Metadata } from "next";
import { AdultGate } from "@/components/character/adult-gate";
import { DiscoverTabs } from "@/components/discover/discover-tabs";
import { pickParams } from "@/components/discover/filter-chips";
import { CharacterGrid, GridSkeleton } from "@/components/discover/section";
import { HIDDEN_ADULT_PAGE_TITLE } from "@/lib/adult-content";
import { listCharacters, popularTags, type CharacterSort } from "@/lib/queries/characters";
import { canSeeAdult, getCurrentUser } from "@/lib/session";
import { discoverSettings, isAdultContentVisible } from "@/lib/settings";
import { cn } from "@/lib/utils";

export async function generateMetadata(): Promise<Metadata> {
  await connection();
  // 성인 콘텐츠를 숨기는 중에는 브라우저 제목에도 성인 탭 이름을 남기지 않는다.
  return { title: (await isAdultContentVisible()) ? "짜릿한" : HIDDEN_ADULT_PAGE_TITLE };
}

const SORTS: Record<string, CharacterSort> = { popular: "popular", likes: "likes", new: "new" };
const SORT_OPTIONS = [
  { value: "popular", label: "대화순" },
  { value: "likes", label: "좋아요순" },
  { value: "new", label: "최신순" },
];

export default function AdultPage(props: PageProps<"/adult">) {
  return (
    <div className="catalog-width flex flex-col gap-6 pb-6">
      <DiscoverTabs />
      <Suspense fallback={<GridSkeleton />}>
        <AdultContent searchParams={props.searchParams} />
      </Suspense>
    </div>
  );
}

async function AdultContent({ searchParams }: { searchParams: PageProps<"/adult">["searchParams"] }) {
  const [viewer, settings] = await Promise.all([getCurrentUser(), discoverSettings()]);
  if (!settings.adultContentVisible) notFound();
  if (!canSeeAdult(viewer)) {
    return (
      <AdultGate destination="/adult" guest={!viewer} verified={!!viewer?.adultVerified}
        expired={!!viewer?.adultVerifiedAt} bonus={settings.signupBonusEnabled} />
    );
  }

  const params = pickParams(await searchParams, ["sort", "tag"]);
  const sort = SORTS[params.sort ?? ""] ?? "popular";
  const [items, tags] = await Promise.all([
    listCharacters({ viewer, adultOnly: true, tag: params.tag, sort, limit: 60 }),
    popularTags(16, viewer, { adultOnly: true }),
  ]);
  const href = (patch: Record<string, string | undefined>) => {
    const next = new URLSearchParams();
    const merged = { ...params, ...patch };
    if (merged.sort && merged.sort !== "popular") next.set("sort", merged.sort);
    if (merged.tag) next.set("tag", merged.tag);
    const qs = next.toString();
    return qs ? `/adult?${qs}` : "/adult";
  };

  return (
    <div className="flex flex-col gap-4 pb-10">
      <div className="flex flex-col gap-1">
        <h1 className="flex items-center gap-2 text-xl font-bold">
          짜릿한
          <span className="rounded bg-red-600 px-1.5 text-xs font-bold leading-5 text-white">19</span>
        </h1>
        <div className="flex flex-wrap items-center justify-between gap-x-2 text-sm text-muted-foreground">
          <p>성인 인증을 마친 분께만 보이는 캐릭터예요.</p>
          <Link href="/settings/safety" className="inline-flex min-h-11 items-center font-semibold underline underline-offset-4">세이프티 설정</Link>
        </div>
      </div>
      {tags.length > 0 && (
        <div className="scrollbar-none -mx-4 flex gap-1.5 overflow-x-auto px-4 sm:-mx-6 sm:px-6">
          <Chip href={href({ tag: undefined })} active={!params.tag}>
            전체
          </Chip>
          {tags.map((t) => (
            <Chip key={t.name} href={href({ tag: t.name })} active={params.tag === t.name}>
              #{t.name}
            </Chip>
          ))}
        </div>
      )}
      <div className="flex flex-wrap gap-1.5">
        {SORT_OPTIONS.map((o) => (
          <Chip key={o.value} href={href({ sort: o.value })} active={(params.sort ?? "popular") === o.value} small>
            {o.label}
          </Chip>
        ))}
      </div>
      <CharacterGrid items={items} />
    </div>
  );
}

function Chip({ href, active, small, children }: { href: string; active: boolean; small?: boolean; children: ReactNode }) {
  return (
    <Link
      href={href}
      scroll={false}
      className={cn(
        "shrink-0 rounded-full border border-border font-medium text-muted-foreground hover:text-foreground",
        small ? "px-3 py-1.5 text-xs" : "px-3.5 py-1.5 text-sm",
        active && "border-primary bg-primary/10 text-primary",
      )}
    >
      {children}
    </Link>
  );
}
