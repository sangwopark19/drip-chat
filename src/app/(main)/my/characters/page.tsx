import { Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { desc, eq, sql } from "drizzle-orm";
import { Plus } from "lucide-react";
import { MyCharacterList, MyCharacterTabs } from "@/components/my-characters/my-character-list";
import { parseSort, parseTab, type MyCharacterTab } from "@/components/my-characters/options";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { db } from "@/db";
import { characters } from "@/db/schema";
import { requireUser } from "@/lib/session";

export const metadata: Metadata = { title: "내 캐릭터" };

export default function MyCharactersPage({ searchParams }: PageProps<"/my/characters">) {
  return (
    <div className="mx-auto flex w-full max-w-4xl flex-col gap-5 px-4 py-6 sm:px-6 sm:py-8">
      <div className="flex items-center justify-between gap-3">
        <h1 className="text-xl font-bold">내 캐릭터</h1>
        <Button asChild className="bg-brand h-9 rounded-xl px-3.5 font-semibold text-white">
          <Link href="/character/new">
            <Plus /> 캐릭터 만들기
          </Link>
        </Button>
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

  // 사용자 한 명의 캐릭터 수는 많지 않으므로 한 번에 읽어 탭 수와 목록을 함께 만든다.
  const rows = await db
    .select({
      id: characters.id,
      name: characters.name,
      imageUrl: sql<string | null>`${characters.images}->0->>'url'`,
      status: characters.status,
      visibility: characters.visibility,
      isAdult: characters.isAdult,
      chatCount: characters.chatCount,
      likeCount: characters.likeCount,
      updatedAt: characters.updatedAt,
    })
    .from(characters)
    .where(eq(characters.creatorId, me.id))
    .orderBy(desc(characters.updatedAt));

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
