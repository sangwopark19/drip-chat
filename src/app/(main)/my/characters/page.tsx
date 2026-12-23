import { Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { and, desc, eq, ne, sql } from "drizzle-orm";
import { ChevronRight, FileClock, Globe, ImagePlus, Plus, Star } from "lucide-react";
import { CARD } from "@/components/home/home-sections";
import { Section } from "@/components/me/section";
import { DraftSnapshotList } from "@/components/my-characters/draft-snapshot-list";
import { MyCharacterList, MyCharacterTabs } from "@/components/my-characters/my-character-list";
import { parseSort, parseTab, type MyCharacterTab } from "@/components/my-characters/options";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { db } from "@/db";
import { characterDrafts, characters } from "@/db/schema";
import { publicLikeCount } from "@/lib/like-counts";
import { STAR_NAME } from "@/lib/config";
import { homeSerif } from "@/lib/fonts";
import { requireUser } from "@/lib/session";
import { cn } from "@/lib/utils";

export const metadata: Metadata = { title: "내 캐릭터" };

/*
 * 내 캐릭터. 머리(만들기·세계관) → 보유 플로린과 수익 바로 가기 → 분류 밑줄 탭·정렬 → 작품 줄 카드 순서다.
 * 홈·상점과 같은 흰 카드 결이고, 캐릭터 이름은 명조(font-serif, homeSerif.variable)로 세운다.
 */
export default function MyCharactersPage({ searchParams }: PageProps<"/my/characters">) {
  return (
    <div className={cn(homeSerif.variable, "mx-auto flex w-full max-w-5xl flex-col gap-5 px-4 py-6 sm:px-6 sm:py-8")}>
      <div className="grid grid-cols-[1fr_auto] items-center gap-3 sm:grid-cols-[1fr_auto_auto]">
        <h1 className="font-serif text-2xl font-bold tracking-tight lg:text-[30px]">내 캐릭터</h1>
        <div className="col-span-2 row-start-2 flex items-center gap-2 sm:col-span-1 sm:col-start-2 sm:row-start-1">
          <Button asChild variant="outline" className="h-10 flex-1 sm:flex-none">
            <Link href="/my/worlds"><Globe /> 내 세계관</Link>
          </Button>
          <Button asChild variant="outline" className="h-10 flex-1 sm:flex-none">
            <Link href="/ai-image"><ImagePlus /> AI 이미지</Link>
          </Button>
        </div>
        <Button asChild className="h-10">
          <Link href="/create"><Plus /> 작품 만들기</Link>
        </Button>
      </div>
      <Suspense fallback={<MyCharactersSkeleton />}>
        <MyCharacters searchParams={searchParams} />
      </Suspense>
    </div>
  );
}

function matchesTab(c: { status: string; visibility: string; isGame: boolean }, tab: MyCharacterTab) {
  if (tab === "all") return true;
  if (tab === "game" || tab === "character") return c.isGame === (tab === "game");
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
        isGame: sql<boolean>`${characters.chatSettings} ? 'game'`,
        // 목록에는 독자 목록과 같이 썸네일(없으면 대표 이미지)을 보인다.
        imageUrl: sql<string | null>`coalesce(nullif(${characters.coverImage}, ''), ${characters.images}->0->>'url')`,
        status: characters.status,
        visibility: characters.visibility,
        isAdult: characters.isAdult,
        isExclusive: characters.isExclusive,
        reviewStatus: characters.reviewStatus,
        chatCount: characters.chatCount,
        likeCount: publicLikeCount,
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
    character: rows.filter((c) => !c.isGame).length,
    game: rows.filter((c) => c.isGame).length,
    public: rows.filter((c) => matchesTab(c, "public")).length,
    private: rows.filter((c) => matchesTab(c, "private")).length,
    link: rows.filter((c) => matchesTab(c, "link")).length,
    draft: rows.filter((c) => matchesTab(c, "draft")).length,
  } satisfies Record<MyCharacterTab, number>;

  const items = rows.filter((c) => matchesTab(c, tab));
  if (sort === "chats") items.sort((a, b) => b.chatCount - a.chatCount || b.updatedAt.getTime() - a.updatedAt.getTime());

  return (
    <div className="flex flex-col gap-4">
      {(rows.length > 0 || me.stars > 0) && (
        // 작품을 고치다 수익을 보러 가는 길. 상점 지갑의 '보유 플로린 · 제작자 수익' 줄과 같은 모양이다.
        <Link
          href="/me/earnings"
          className={cn("group flex w-full items-center gap-2 rounded-xl px-4 py-3 text-sm", CARD)}
        >
          <Star aria-hidden className="size-4 shrink-0 fill-amber-400 text-amber-400" />
          <span className="truncate">
            보유 {STAR_NAME}
            <span className="ml-1.5 font-serif font-bold tabular-nums">{me.stars.toLocaleString()}</span>
          </span>
          <span className="ml-auto flex shrink-0 items-center gap-0.5 pl-2 text-[13px] text-muted-foreground group-hover:text-foreground">
            제작자 수익 <ChevronRight aria-hidden className="size-4" />
          </span>
        </Link>
      )}
      <MyCharacterTabs tab={tab} sort={sort} counts={counts} />
      <MyCharacterList items={items} tab={tab} />
      {tab === "draft" && (
        <Section
          title={
            <>
              <FileClock aria-hidden className="size-4" /> 임시 저장 내역
            </>
          }
          description="임시 저장할 때마다 남는 기록이에요. 최대 50개, 저장한 날부터 1년 동안 보관해요."
          action={<span className="shrink-0 text-xs tabular-nums text-muted-foreground">{snapshots.length} / 50</span>}
        >
          <DraftSnapshotList items={snapshots.map((s) => ({ ...s, updatedAt: s.updatedAt.toISOString() }))} />
        </Section>
      )}
    </div>
  );
}

function MyCharactersSkeleton() {
  return (
    <div className="flex flex-col gap-4">
      <Skeleton className="h-9 w-56 rounded-full" />
      <Skeleton className="h-11 w-full rounded-lg" />
      <div className={cn("flex flex-col divide-y divide-border/60 rounded-3xl", CARD)}>
        {Array.from({ length: 4 }, (_, i) => (
          <div key={i} className="flex items-center gap-3 px-4 py-3.5 sm:px-5">
            <Skeleton className="aspect-[3/4] w-12 rounded-lg" />
            <div className="flex flex-1 flex-col gap-2">
              <Skeleton className="h-4 w-32" />
              <Skeleton className="h-3 w-24" />
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
