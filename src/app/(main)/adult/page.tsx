import { Suspense, type ReactNode } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import type { Metadata } from "next";
import { Lock, ShieldAlert, ToggleRight, UserRound } from "lucide-react";
import { DiscoverTabs } from "@/components/discover/discover-tabs";
import { pickParams } from "@/components/discover/filter-chips";
import { CharacterGrid, GridSkeleton } from "@/components/discover/section";
import { Button } from "@/components/ui/button";
import { HIDDEN_ADULT_PAGE_TITLE } from "@/lib/adult-content";
import { listCharacters, popularTags, type CharacterSort } from "@/lib/queries/characters";
import { canSeeAdult, getCurrentUser } from "@/lib/session";
import { isAdultContentVisible } from "@/lib/settings";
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
    <div className="mx-auto flex w-full max-w-6xl flex-col gap-5 px-4 py-5 sm:px-6">
      <DiscoverTabs />
      <Suspense fallback={<GridSkeleton />}>
        <AdultContent searchParams={props.searchParams} />
      </Suspense>
    </div>
  );
}

async function AdultContent({ searchParams }: { searchParams: PageProps<"/adult">["searchParams"] }) {
  const [viewer, visible] = await Promise.all([getCurrentUser(), isAdultContentVisible()]);
  // 사이트가 성인 콘텐츠를 숨기는 중에는 성인 탭 화면 자체가 없는 것으로 보인다(로그인·인증 안내도 하지 않는다).
  if (!visible) notFound();

  if (!viewer) {
    return (
      <AdultLock
        icon={<UserRound className="size-6" />}
        title="로그인이 필요해요"
        description="성인 전용 캐릭터는 로그인 후 성인 인증을 마친 분만 볼 수 있어요."
        action={
          <Button asChild className="bg-brand h-11 rounded-full px-6 text-white">
            <Link href="/login?next=/adult">로그인하기</Link>
          </Button>
        }
      />
    );
  }
  if (!viewer.adultVerified) {
    return (
      <AdultLock
        icon={<ShieldAlert className="size-6" />}
        title={viewer.adultVerifiedAt ? "성인 인증 기간이 끝났어요" : "성인 인증이 필요해요"}
        description={
          viewer.adultVerifiedAt
            ? "성인 인증은 1년마다 휴대폰 본인확인으로 다시 해요. 다시 인증하면 바로 이어서 볼 수 있어요."
            : "이곳의 캐릭터는 청소년에게 유해한 내용을 담고 있을 수 있어 휴대폰 본인확인으로 만 19세 이상임을 확인한 분만 볼 수 있어요."
        }
        action={
          <Button asChild className="bg-brand h-11 rounded-full px-6 text-white">
            <Link href="/settings/safety?next=/adult">{viewer.adultVerifiedAt ? "다시 인증하기" : "성인 인증하러 가기"}</Link>
          </Button>
        }
      />
    );
  }
  if (!canSeeAdult(viewer)) {
    return (
      <AdultLock
        icon={<ToggleRight className="size-6" />}
        title="성인작 탐색이 꺼져 있어요"
        description="세이프티 필터에서 '성인작 보기'를 켜면 성인 전용 캐릭터를 둘러볼 수 있어요. 언제든 다시 끌 수 있어요."
        action={
          <Button asChild className="bg-brand h-11 rounded-full px-6 text-white">
            <Link href="/settings/safety">성인작 탐색 켜기</Link>
          </Button>
        }
      />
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
        <p className="text-sm text-muted-foreground">성인 인증을 마친 분께만 보이는 캐릭터예요.</p>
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

function AdultLock({ icon, title, description, action }: { icon: ReactNode; title: string; description: string; action: ReactNode }) {
  return (
    <div className="flex flex-col items-center gap-4 rounded-2xl border border-border/70 bg-card px-6 py-16 text-center">
      <div className="relative flex size-16 items-center justify-center rounded-full bg-red-600/15 text-red-400">
        {icon}
        <span className="absolute -bottom-1 -right-1 flex size-7 items-center justify-center rounded-full border-2 border-card bg-red-600 text-white">
          <Lock className="size-3.5" />
        </span>
      </div>
      <div className="flex max-w-sm flex-col gap-1.5">
        <h1 className="text-lg font-bold">{title}</h1>
        <p className="text-sm leading-relaxed text-muted-foreground">{description}</p>
      </div>
      {action}
      <p className="text-[11px] text-muted-foreground/70">만 19세 미만은 이용할 수 없어요.</p>
    </div>
  );
}
