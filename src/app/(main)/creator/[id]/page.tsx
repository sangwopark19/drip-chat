import { Suspense } from "react";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { CreatorHeader, CreatorHeaderSkeleton } from "@/components/creator/creator-header";
import { FeaturedWork, FeaturedWorkSkeleton } from "@/components/creator/featured-work";
import { LinkTabs } from "@/components/creator/link-tabs";
import { UnblockButton } from "@/components/creator/unblock-button";
import { EmptyState } from "@/components/discover/section";
import { PageFrame } from "@/components/layout/page-header";
import { PostCard } from "@/components/posts/post-card";
import { PostComposer } from "@/components/posts/post-composer";
import { Skeleton } from "@/components/ui/skeleton";
import { listCharacters } from "@/lib/queries/characters";
import { countCreatorPosts, getCreatorProfile, listCreatorPosts } from "@/lib/queries/creator";
import { getCurrentUser } from "@/lib/session";
import { isAdultContentVisible } from "@/lib/settings";

export const metadata: Metadata = { title: "제작자" };

/*
 * 제작자 프로필. 머리(사진·이름·소개·수치·팔로우) 아래 '작품 · 게시글' 탭을 둔다.
 * 작품 탭은 대화 수 1위를 대표작으로 맨 앞에 두고 나머지와 같은 표지 격자로 보여 준다.
 * 게시글 탭은 알림(?tab=posts)으로 바로 들어오므로 대표작 없이 글부터 보여 준다.
 */
export default function CreatorPage({ params, searchParams }: PageProps<"/creator/[id]">) {
  return (
    <PageFrame className="gap-5 lg:gap-7">
      <Suspense fallback={<CreatorSkeleton />}>
        <Creator params={params} searchParams={searchParams} />
      </Suspense>
    </PageFrame>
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
        <EmptyState title="차단한 사용자예요" action={
          <>
            <p className="-mt-2 text-sub break-keep text-muted-foreground">차단을 해제하면 이 사용자의 작품과 게시글을 다시 볼 수 있어요.</p>
            <UnblockButton kind="user" id={id} size="lg" />
          </>
        } />
      </>
    );
  }

  const adultVisible = await isAdultContentVisible();
  const [postCount, characters, posts] = await Promise.all([
    countCreatorPosts(id, { excludeAdult: !relation.isSelf && !adultVisible }),
    tab === "characters" ? listCharacters({ viewer, creatorId: id, sort: "popular", limit: 60 }) : Promise.resolve([]),
    tab === "posts" && !relation.blockedMe ? listCreatorPosts(id, viewer) : Promise.resolve([]),
  ]);
  // 기존 인기순 1위를 유지하고 다른 공개작과 같은 행에서 비교한다.
  const [featured, ...others] = characters;

  return (
    <>
      <CreatorHeader creator={profile} relation={relation} />
      <div className="flex flex-col gap-5">
        <LinkTabs
          active={tab}
          tabs={[
            { value: "characters", label: "작품", href: path, count: profile.characters },
            { value: "posts", label: "게시글", href: `${path}?tab=posts`, count: relation.blockedMe ? undefined : postCount },
          ]}
        />

        {tab === "characters" ? (
          !featured ? (
            <EmptyState title="아직 공개한 작품이 없어요" />
          ) : (
            <FeaturedWork c={featured} others={others} />
          )
        ) : relation.blockedMe ? (
          <EmptyState title="이 사용자의 게시글을 볼 수 없어요" />
        ) : (
          <div className="flex w-full max-w-read flex-col gap-3">
            {relation.isSelf && viewer && <PostComposer adultVerified={viewer.adultVerified} adultOption={adultVisible} />}
            {posts.length === 0 ? (
              <EmptyState title={relation.isSelf ? "첫 게시글로 팔로워에게 인사를 건네 보세요" : "아직 올린 게시글이 없어요"} />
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
        <Skeleton className="h-11 w-48" />
        <FeaturedWorkSkeleton />
      </div>
    </>
  );
}
