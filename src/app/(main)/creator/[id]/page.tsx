import { Suspense } from "react";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { and, count, eq, sql } from "drizzle-orm";
import { CharacterCard, CharacterCardSkeleton } from "@/components/character/character-card";
import { CreatorHeader } from "@/components/creator/creator-header";
import { Skeleton } from "@/components/ui/skeleton";
import { db } from "@/db";
import { characters, follows, user } from "@/db/schema";
import { listCharacters } from "@/lib/queries/characters";
import { getCurrentUser } from "@/lib/session";

export const metadata: Metadata = { title: "크리에이터" };

export default function CreatorPage({ params }: PageProps<"/creator/[id]">) {
  return (
    <div className="mx-auto flex w-full max-w-6xl flex-col gap-8 px-4 py-6 sm:px-6 sm:py-8">
      <Suspense fallback={<CreatorSkeleton />}>
        <Creator params={params} />
      </Suspense>
    </div>
  );
}

async function Creator({ params }: { params: PageProps<"/creator/[id]">["params"] }) {
  const { id } = await params;
  if (!id || id.length > 64) notFound();
  await connection();

  const [[creator], viewer] = await Promise.all([
    db.select({ id: user.id, name: user.name, image: user.image, bio: user.bio }).from(user).where(eq(user.id, id)),
    getCurrentUser(),
  ]);
  if (!creator) notFound();

  const publicCharacters = and(
    eq(characters.creatorId, id),
    eq(characters.status, "published"),
    eq(characters.visibility, "public"),
  );
  const [[followers], [following], [stats], [viewerFollow], list] = await Promise.all([
    db.select({ value: count() }).from(follows).where(eq(follows.followingId, id)),
    db.select({ value: count() }).from(follows).where(eq(follows.followerId, id)),
    db
      .select({ characters: count(), totalChats: sql<number>`coalesce(sum(${characters.chatCount}), 0)::int` })
      .from(characters)
      .where(publicCharacters),
    viewer && viewer.id !== id
      ? db
          .select({ id: follows.followerId })
          .from(follows)
          .where(and(eq(follows.followerId, viewer.id), eq(follows.followingId, id)))
      : Promise.resolve([]),
    listCharacters({ viewer, creatorId: id, sort: "popular", limit: 60 }),
  ]);

  return (
    <>
      <CreatorHeader
        creator={{
          ...creator,
          followers: followers?.value ?? 0,
          following: following?.value ?? 0,
          characters: stats?.characters ?? 0,
          totalChats: Number(stats?.totalChats ?? 0),
        }}
        viewer={viewer ? { isSelf: viewer.id === id, following: Boolean(viewerFollow) } : null}
      />

      <section className="flex flex-col gap-4">
        <h2 className="text-lg font-bold">
          {creator.name}의 캐릭터 <span className="text-sm font-medium text-muted-foreground">{list.length}</span>
        </h2>
        {list.length === 0 ? (
          <p className="rounded-2xl border border-dashed p-10 text-center text-sm text-muted-foreground">
            아직 공개된 캐릭터가 없어요.
          </p>
        ) : (
          <div className="grid grid-cols-2 gap-x-3 gap-y-6 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6">
            {list.map((c) => (
              <CharacterCard key={c.id} c={c} />
            ))}
          </div>
        )}
      </section>
    </>
  );
}

function CreatorSkeleton() {
  return (
    <>
      <Skeleton className="h-72 w-full rounded-3xl" />
      <div className="grid grid-cols-2 gap-x-3 gap-y-6 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6">
        {Array.from({ length: 6 }, (_, i) => (
          <CharacterCardSkeleton key={i} />
        ))}
      </div>
    </>
  );
}
