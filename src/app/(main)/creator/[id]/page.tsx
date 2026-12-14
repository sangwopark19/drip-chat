import { Suspense } from "react";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Ban } from "lucide-react";
import { CharacterCardSkeleton } from "@/components/character/character-card";
import { CreatorHeader, CreatorHeaderSkeleton } from "@/components/creator/creator-header";
import { FeaturedWork, FeaturedWorkSkeleton } from "@/components/creator/featured-work";
import { LinkTabs } from "@/components/creator/link-tabs";
import { UnblockButton } from "@/components/creator/unblock-button";
import { CARD } from "@/components/home/home-sections";
import { PostCard } from "@/components/posts/post-card";
import { PostComposer } from "@/components/posts/post-composer";
import { CoverGrid } from "@/components/discover/tab-board";
import { Skeleton } from "@/components/ui/skeleton";
import { homeSerif } from "@/lib/fonts";
import { listCharacters } from "@/lib/queries/characters";
import { countCreatorPosts, getCreatorProfile, listCreatorPosts } from "@/lib/queries/creator";
import { withOpeningLines } from "@/lib/queries/home";
import { getCurrentUser } from "@/lib/session";
import { isAdultContentVisible } from "@/lib/settings";
import { cn } from "@/lib/utils";

export const metadata: Metadata = { title: "제작자" };

/*
 * 제작자 프로필. 머리(사진·이름·소개·수치·팔로우) 아래 '캐릭터 · 게시글' 탭을 둔다.
 * 캐릭터 탭은 대화 수 1위를 대표작 대사 카드로 세우고 나머지를 홈 표지 카드 격자로 보여 준다.
 * 게시글 탭은 알림(?tab=posts)으로 바로 들어오므로 대표작 없이 글부터 보여 준다.
 */
export default function CreatorPage({ params, searchParams }: PageProps<"/creator/[id]">) {
  return (
    <div className={cn(homeSerif.variable, "mx-auto flex w-full max-w-6xl flex-col gap-7 px-4 py-6 sm:px-6 sm:py-8 lg:gap-9")}>
      <Suspense fallback={<CreatorSkeleton />}>
        <Creator params={params} searchParams={searchParams} />
      </Suspense>
    </div>
  );
}

async function Creator({
  params,
  searchParams,
}: {
  params: PageProps<"/creator/[id]">["params"];
  searchParams: PageProps<"/creator/[id]">["searchParams"];
}) {
  const [{ id }, query, viewer] = await Promise.all([params, searchParams, getCurrentUser()]);
  const data = await getCreatorProfile(id, viewer);
  if (!data) notFound();
  const { profile, relation } = data;
  const tab = query.tab === "posts" ? "posts" : "characters";
  const path = `/creator/${id}`;

  if (relation.blockedByMe) {
    return (
      <>
        <CreatorHeader creator={profile} relation={relation} />
        <div className={cn("flex flex-col items-center gap-3 rounded-3xl p-10 text-center", CARD)}>
          <span className="flex size-12 items-center justify-center rounded-full bg-primary/12 text-primary">
            <Ban aria-hidden className="size-6" />
          </span>
          <p className="font-semibold">차단한 사용자예요</p>
          <p className="text-sm text-muted-foreground">차단을 해제하면 이 사용자의 캐릭터와 게시글을 다시 볼 수 있어요.</p>
          <UnblockButton kind="user" id={id} />
        </div>
      </>
    );
  }

  const adultVisible = await isAdultContentVisible();
  const [postCount, characters, posts] = await Promise.all([
    countCreatorPosts(id, { excludeAdult: !relation.isSelf && !adultVisible }),
    tab === "characters" ? listCharacters({ viewer, creatorId: id, sort: "popular", limit: 60 }) : Promise.resolve([]),
    tab === "posts" && !relation.blockedMe ? listCreatorPosts(id, viewer) : Promise.resolve([]),
  ]);
  // 대표작은 대화 수 1위 (listCharacters popular = 대화 수 순). 대사 한 줄은 소개 글이나 첫 대사에서 고른다.
  const [featured] = characters.length ? await withOpeningLines(characters.slice(0, 1)) : [];
  const others = characters.slice(1);

  return (
    <>
      <CreatorHeader creator={profile} relation={relation} />
      <div className="flex flex-col gap-5">
        <LinkTabs
          active={tab}
          tabs={[
            { value: "characters", label: "캐릭터", href: path, count: profile.characters },
            { value: "posts", label: "게시글", href: `${path}?tab=posts`, count: relation.blockedMe ? undefined : postCount },
          ]}
        />

        {tab === "characters" ? (
          !featured ? (
            <p className={cn("rounded-3xl p-10 text-center text-sm text-muted-foreground", CARD)}>아직 공개된 캐릭터가 없어요.</p>
          ) : (
            <div className="flex flex-col gap-8 pt-2 lg:gap-10">
              <FeaturedWork c={featured} />
              {others.length > 0 && <CoverGrid items={others} showCreator={false} />}
            </div>
          )
        ) : relation.blockedMe ? (
          <p className={cn("rounded-3xl p-10 text-center text-sm text-muted-foreground", CARD)}>이 사용자의 게시글을 볼 수 없어요.</p>
        ) : (
          <div className="mx-auto flex w-full max-w-2xl flex-col gap-3">
            {relation.isSelf && viewer && <PostComposer adultVerified={viewer.adultVerified} adultOption={adultVisible} />}
            {posts.length === 0 ? (
              <p className={cn("rounded-3xl p-10 text-center text-sm text-muted-foreground", CARD)}>
                {relation.isSelf ? "첫 게시글로 팔로워에게 인사를 건네 보세요." : "아직 올린 게시글이 없어요."}
              </p>
            ) : (
              posts.map((p) => (
                <PostCard
                  key={p.id}
                  post={p}
                  author={{ id: profile.id, name: profile.name, image: profile.image, badge: profile.badge }}
                  viewer={
                    viewer
                      ? { id: viewer.id, isAdmin: viewer.role === "admin", adultVerified: viewer.adultVerified, adultOption: adultVisible }
                      : null
                  }
                />
              ))
            )}
          </div>
        )}
      </div>
    </>
  );
}

function CreatorSkeleton() {
  return (
    <>
      <CreatorHeaderSkeleton />
      <div className="flex flex-col gap-5">
        <Skeleton className="h-10 w-48" />
        <div className="flex flex-col gap-8 pt-2 lg:gap-10">
          <FeaturedWorkSkeleton />
          <div className="grid grid-cols-2 gap-x-3 gap-y-7 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6 lg:gap-x-5">
            {Array.from({ length: 6 }, (_, i) => (
              <CharacterCardSkeleton key={i} />
            ))}
          </div>
        </div>
      </div>
    </>
  );
}
