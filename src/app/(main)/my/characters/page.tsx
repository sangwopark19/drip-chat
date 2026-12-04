import { Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { and, desc, eq, ne, sql } from "drizzle-orm";
import { Globe, Plus } from "lucide-react";
import { DraftSnapshotList } from "@/components/my-characters/draft-snapshot-list";
import { MyCharacterList, MyCharacterTabs } from "@/components/my-characters/my-character-list";
import { parseSort, parseTab, type MyCharacterTab } from "@/components/my-characters/options";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { db } from "@/db";
import { characterDrafts, characters } from "@/db/schema";
import { requireUser } from "@/lib/session";

export const metadata: Metadata = { title: "내 캐릭터" };

export default function MyCharactersPage({ searchParams }: PageProps<"/my/characters">) {
  return (
    <div className="mx-auto flex w-full max-w-4xl flex-col gap-5 px-4 py-6 sm:px-6 sm:py-8">
      <div className="flex items-center justify-between gap-3">
        <h1 className="text-xl font-bold">내 캐릭터</h1>
        <div className="flex items-center gap-2">
          <Button asChild variant="outline" className="h-9 rounded-xl px-3.5 font-semibold">
            <Link href="/my/worlds">
              <Globe /> 내 세계관
            </Link>
          </Button>
          <Button asChild className="bg-brand h-9 rounded-xl px-3.5 font-semibold text-white">
            <Link href="/character/new">
              <Plus /> 캐릭터 만들기
            </Link>
          </Button>
        </div>
      </div>
      <Suspense fallback={<MyCharactersSkeleton />}>
        <MyCharacters searchParams={searchParams} />
      </Suspense>
    </div>
  );
}

function matchesTab(c: { status: string; visibility: string }, tab: MyCharacterTab) {
  if (tab === "all") return true;
  if (tab === "draft") return c.status === "draft";
  return c.status === "published" && c.visibility === tab;
}

async function MyCharacters({ searchParams }: { searchParams: PageProps<"/my/characters">["searchParams"] }) {
  const me = await requireUser("/my/characters");
  const query = await searchParams;
  const tab = parseTab(query.tab);
  const sort = parseSort(query.sort);

  // 사용자 한 명의 캐릭터 수는 많지 않으므로 한 번에 읽어 탭 수와 목록을 함께 만든다. 삭제한 캐릭터는 빼고 보여 준다.
  const [rows, snapshots] = await Promise.all([
    db
      .select({
        id: characters.id,
        name: characters.name,
        imageUrl: sql<string | null>`${characters.images}->0->>'url'`,
        status: characters.status,
        visibility: characters.visibility,
        isAdult: characters.isAdult,
        isExclusive: characters.isExclusive,
        reviewStatus: characters.reviewStatus,
        chatCount: characters.chatCount,
        likeCount: characters.likeCount,
        updatedAt: characters.updatedAt,
        // 단일 테이블 조회에서는 drizzle이 컬럼 테이블명을 생략하므로 하위 쿼리는 이름을 직접 쓴다.
        hasRevision: sql<boolean>`exists (
          select 1 from "character_drafts" d
          where d."character_id" = "characters"."id" and d."data" ? '_revision'
        )`,
      })
      .from(characters)
      .where(and(eq(characters.creatorId, me.id), ne(characters.status, "deleted")))
      .orderBy(desc(characters.updatedAt)),
    tab === "draft"
      ? db
          .select({
            id: characterDrafts.id,
            name: characterDrafts.name,
            characterId: characterDrafts.characterId,
            characterStatus: characters.status,
            revision: sql<boolean>`${characterDrafts.data} ? '_revision'`,
            updatedAt: characterDrafts.updatedAt,
          })
          .from(characterDrafts)
          .leftJoin(characters, eq(characters.id, characterDrafts.characterId))
          .where(eq(characterDrafts.userId, me.id))
          .orderBy(desc(characterDrafts.updatedAt))
          .limit(50)
      : Promise.resolve([]),
  ]);

  const counts = {
    all: rows.length,
    public: rows.filter((c) => matchesTab(c, "public")).length,
    private: rows.filter((c) => matchesTab(c, "private")).length,
    link: rows.filter((c) => matchesTab(c, "link")).length,
    draft: rows.filter((c) => matchesTab(c, "draft")).length,
  } satisfies Record<MyCharacterTab, number>;

  const items = rows.filter((c) => matchesTab(c, tab));
  if (sort === "chats") items.sort((a, b) => b.chatCount - a.chatCount || b.updatedAt.getTime() - a.updatedAt.getTime());

  return (
    <div className="flex flex-col gap-4">
      <MyCharacterTabs tab={tab} sort={sort} counts={counts} />
      <MyCharacterList items={items} tab={tab} />
      {tab === "draft" && (
        <DraftSnapshotList items={snapshots.map((s) => ({ ...s, updatedAt: s.updatedAt.toISOString() }))} />
      )}
    </div>
  );
}

function MyCharactersSkeleton() {
  return (
    <div className="flex flex-col gap-4">
      <Skeleton className="h-8 w-full rounded-full" />
      {Array.from({ length: 3 }, (_, i) => (
        <Skeleton key={i} className="h-36 w-full rounded-2xl" />
      ))}
    </div>
  );
}
