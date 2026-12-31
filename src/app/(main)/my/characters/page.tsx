import { Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { and, desc, eq, ne, sql } from "drizzle-orm";
import { ChevronRight, Globe, ImagePlus, Plus, Star } from "lucide-react";
import { EmptyState } from "@/components/discover/section";
import { PageFrame, PageHeader } from "@/components/layout/page-header";
import { Section } from "@/components/me/section";
import { DraftSnapshotList } from "@/components/my-characters/draft-snapshot-list";
import { MyCharacterList, MyCharacterTabs } from "@/components/my-characters/my-character-list";
import { matchesTab, MY_CHARACTER_TABS, parseSort, parseTab, type MyCharacterTab } from "@/components/my-characters/options";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { db } from "@/db";
import { characterDrafts, characters } from "@/db/schema";
import { publicLikeCount } from "@/lib/like-counts";
import { STAR_NAME } from "@/lib/config";
import { requireUser } from "@/lib/session";
import { cn } from "@/lib/utils";

export const metadata: Metadata = { title: "내 작품" };

const title = "내 작품";
const createButton = (
  <Button asChild size="lg" className="px-4">
    <Link href="/create"><Plus aria-hidden /> 작품 만들기</Link>
  </Button>
);

/*
 * 내 작품. 머리(작품 만들기) → 세계관·AI 이미지·플로린으로 가는 작은 링크 한 줄 → 분류와 정렬 → 작품 줄 순서다.
 * 만든 작품이 없으면 만들기 버튼은 빈 상태 안에 하나만 둔다.
 */
export default function MyCharactersPage({ searchParams }: PageProps<"/my/characters">) {
  return (
    <PageFrame className="gap-1">
      <Suspense fallback={<MyCharactersSkeleton />}>
        <MyCharacters searchParams={searchParams} />
      </Suspense>
    </PageFrame>
  );
}

async function MyCharacters({ searchParams }: { searchParams: PageProps<"/my/characters">["searchParams"] }) {
  const me = await requireUser("/my/characters");
  const query = await searchParams;
  const tab = parseTab(query.tab);
  const sort = parseSort(query.sort);

  // 사용자 한 명의 작품 수는 많지 않으므로 한 번에 읽어 탭 수와 목록을 함께 만든다. 삭제한 작품은 빼고 보여 준다.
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
        reviewNote: characters.reviewNote,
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

  const counts = Object.fromEntries(
    MY_CHARACTER_TABS.map(({ value }) => [value, rows.filter((c) => matchesTab(c, value)).length]),
  ) as Record<MyCharacterTab, number>;

  const items = rows.filter((c) => matchesTab(c, tab));
  if (sort === "chats") items.sort((a, b) => b.chatCount - a.chatCount || b.updatedAt.getTime() - a.updatedAt.getTime());

  return (
    <>
      <PageHeader title={title} action={rows.length > 0 && createButton} />
      <nav aria-label="제작 도구" className="flex flex-wrap items-center gap-x-4 text-sub font-semibold text-muted-foreground">
        <Link href="/my/worlds" className={TOOL}><Globe aria-hidden className="size-4" /> 내 세계관</Link>
        <Link href="/ai-image" className={TOOL}><ImagePlus aria-hidden className="size-4" /> AI 이미지</Link>
        {(rows.length > 0 || me.stars > 0) && (
          <Link href="/me/earnings" aria-label={`보유 ${STAR_NAME} ${me.stars.toLocaleString()}, 제작자 수익 보기`} className={cn(TOOL, "sm:ml-auto")}>
            <Star aria-hidden className="size-4" /> {STAR_NAME}
            <span className="text-foreground tabular-nums">{me.stars.toLocaleString()}</span>
            <ChevronRight aria-hidden className="size-4" />
          </Link>
        )}
      </nav>
      {rows.length > 0 && <MyCharacterTabs tab={tab} sort={sort} counts={counts} />}
      {rows.length === 0 ? (
        <EmptyState title="아직 만든 작품이 없어요" action={createButton} />
      ) : items.length === 0 ? (
        <EmptyState title={tab === "draft" ? "임시 저장한 작품이 없어요" : "이 분류에 해당하는 작품이 없어요"} />
      ) : (
        <MyCharacterList items={items} />
      )}
      {tab === "draft" && (
        <Section
          title="임시 저장 내역"
          description="임시 저장할 때마다 남는 기록이에요. 최대 50개, 저장한 날부터 1년 동안 보관해요."
          action={<span className="shrink-0 text-label tabular-nums text-muted-foreground">{snapshots.length} / 50</span>}
          className="mt-4"
        >
          <DraftSnapshotList items={snapshots.map((s) => ({ ...s, updatedAt: s.updatedAt.toISOString() }))} />
        </Section>
      )}
    </>
  );
}

const TOOL = "flex min-h-11 items-center gap-1 rounded-full transition-colors hover:text-foreground";

function MyCharactersSkeleton() {
  return (
    <>
      <PageHeader title={title} action={createButton} />
      <div aria-busy className="flex flex-col gap-1">
        <div className="flex h-11 items-center"><Skeleton className="h-5 w-56 rounded-full" /></div>
        <div className="flex h-11 items-center"><Skeleton className="h-6 w-64 rounded-full" /></div>
        {Array.from({ length: 4 }, (_, i) => (
          <div key={i} className="flex items-center gap-3 border-b py-4">
            <Skeleton className="aspect-[3/4] w-[76px] shrink-0 rounded-poster sm:w-20" />
            <div className="flex flex-1 flex-col gap-2">
              <Skeleton className="h-5 w-32" />
              <Skeleton className="h-4 w-24" />
            </div>
          </div>
        ))}
      </div>
    </>
  );
}
