import { Suspense } from "react";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Ban } from "lucide-react";
import { CharacterCard, CharacterCardSkeleton } from "@/components/character/character-card";
import { CreatorHeader } from "@/components/creator/creator-header";
import { LinkTabs } from "@/components/creator/link-tabs";
import { UnblockButton } from "@/components/creator/unblock-button";
import { PostCard } from "@/components/posts/post-card";
import { PostComposer } from "@/components/posts/post-composer";
import { Skeleton } from "@/components/ui/skeleton";
import { listCharacters } from "@/lib/queries/characters";
import { countCreatorPosts, getCreatorProfile, listCreatorPosts } from "@/lib/queries/creator";
import { getCurrentUser } from "@/lib/session";
import { isAdultContentVisible } from "@/lib/settings";

export const metadata: Metadata = { title: "크리에이터" };

export default function CreatorPage({ params, searchParams }: PageProps<"/creator/[id]">) {
  return (
    <div className="mx-auto flex w-full max-w-6xl flex-col gap-6 px-4 py-6 sm:px-6 sm:py-8">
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
        <div className="flex flex-col items-center gap-3 rounded-2xl border border-dashed p-10 text-center">
          <Ban className="size-8 text-muted-foreground" />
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

  return (
    <>
      <CreatorHeader creator={profile} relation={relation} />
      <div className="flex flex-col gap-4">
        <LinkTabs
          active={tab}
          tabs={[
            { value: "characters", label: "캐릭터", href: path, count: profile.characters },
            { value: "posts", label: "게시글", href: `${path}?tab=posts`, count: relation.blockedMe ? undefined : postCount },
          ]}
        />

        {tab === "characters" ? (
          characters.length === 0 ? (
            <p className="rounded-2xl border border-dashed p-10 text-center text-sm text-muted-foreground">아직 공개된 캐릭터가 없어요.</p>
          ) : (
            <div className="grid grid-cols-2 gap-x-3 gap-y-6 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6">
              {characters.map((c) => (
                <CharacterCard key={c.id} c={c} />
              ))}
            </div>
          )
        ) : relation.blockedMe ? (
          <p className="rounded-2xl border border-dashed p-10 text-center text-sm text-muted-foreground">이 사용자의 게시글을 볼 수 없어요.</p>
        ) : (
          <div className="mx-auto flex w-full max-w-2xl flex-col gap-3">
            {relation.isSelf && viewer && <PostComposer adultVerified={viewer.adultVerified} adultOption={adultVisible} />}
            {posts.length === 0 ? (
              <p className="rounded-2xl border border-dashed p-10 text-center text-sm text-muted-foreground">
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
      <Skeleton className="h-80 w-full rounded-3xl" />
      <Skeleton className="h-10 w-48" />
      <div className="grid grid-cols-2 gap-x-3 gap-y-6 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6">
        {Array.from({ length: 6 }, (_, i) => (
          <CharacterCardSkeleton key={i} />
        ))}
      </div>
    </>
  );
}
