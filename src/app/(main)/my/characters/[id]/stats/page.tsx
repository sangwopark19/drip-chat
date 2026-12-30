import { ordinaryRoom } from "@/lib/chat/room-mode";
import { Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { and, eq, gte, sql } from "drizzle-orm";
import { ArrowLeft, Eye, Heart, MessageCircle, MessagesSquare, Pencil, Star, Users } from "lucide-react";
import { CARD } from "@/components/home/home-sections";
import { SceneInsights } from "@/components/my-characters/scene-insights";
import { DailyBarChart, type DailyPoint } from "@/components/my-characters/daily-bar-chart";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { db } from "@/db";
import { characters, chatRooms, comments, creatorEarnings, likes, messages } from "@/db/schema";
import { publicLikeCount } from "@/lib/like-counts";
import { STAR_NAME } from "@/lib/config";
import { homeSerif } from "@/lib/fonts";
import { compactNumber } from "@/lib/format";
import { kstDay, shiftDay } from "@/lib/points";
import { requireUser } from "@/lib/session";
import { cn } from "@/lib/utils";

export const metadata: Metadata = { title: "캐릭터 통계", robots: { index: false, follow: false } };

const DAYS = 30;

/*
 * 캐릭터 통계. 요약 카드(작품·기간·바로 가기·숫자 다섯 개) → 일별 막대 차트 세 개 순서다.
 * 1024px 이상은 대화 수 차트를 넓게, 나머지 둘을 나란히 둔다. 홈·상점과 같은 흰 카드 결이고 이름·숫자는 명조로 세운다.
 */
export default function CharacterStatsPage({ params }: PageProps<"/my/characters/[id]/stats">) {
  return (
    <div className={cn(homeSerif.variable, "mx-auto flex w-full max-w-5xl flex-col gap-5 px-4 py-6 sm:px-6 sm:py-8")}>
      <Suspense fallback={<StatsSkeleton />}>
        <CharacterStats params={params} />
      </Suspense>
    </div>
  );
}

const kstDayExpr = (column: unknown) => sql<string>`to_char((${column} at time zone 'Asia/Seoul'), 'YYYY-MM-DD')`;

/** 최근 DAYS일의 날짜 목록 (KST, 오래된 날부터) */
function lastDays() {
  const today = kstDay();
  return Array.from({ length: DAYS }, (_, i) => shiftDay(today, i - (DAYS - 1)));
}

function fill(days: string[], rows: { day: string; value: number }[]): DailyPoint[] {
  const map = new Map(rows.map((r) => [r.day, Number(r.value)]));
  return days.map((day) => ({ day, value: map.get(day) ?? 0 }));
}

async function CharacterStats({ params }: Pick<PageProps<"/my/characters/[id]/stats">, "params">) {
  const { id } = await params;
  const me = await requireUser(`/my/characters/${id}/stats`);
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const [character] = await db
    .select({
      id: characters.id,
      name: characters.name,
      imageUrl: sql<string | null>`coalesce(nullif(${characters.coverImage}, ''), ${characters.images}->0->>'url')`,
      creatorId: characters.creatorId,
      status: characters.status,
      chatCount: characters.chatCount,
      likeCount: publicLikeCount,
      commentCount: characters.commentCount,
    })
    .from(characters)
    .where(eq(characters.id, id));
  if (!character || character.status === "deleted" || (character.creatorId !== me.id && me.role !== "admin")) notFound();

  const days = lastDays();
  const since = new Date(`${days[0]}T00:00:00+09:00`);
  const msgDay = kstDayExpr(messages.createdAt);
  const userMessages = and(
    ordinaryRoom, eq(chatRooms.characterId, id),
    eq(messages.role, "user"),
    gte(messages.createdAt, since),
    // 분기로 복사된 지난 메시지(원래 시각 유지)는 새 방이 만들어지기 전 시각이라 빼고 센다.
    sql`${messages.createdAt} >= ${chatRooms.createdAt}`,
  );

  const [chatRows, [uniqueUsers], likeRows, commentRows, earningRows] = await Promise.all([
    db
      .select({ day: msgDay, chats: sql<number>`count(*)::int`, users: sql<number>`count(distinct ${chatRooms.userId})::int` })
      .from(messages)
      .innerJoin(chatRooms, eq(chatRooms.id, messages.roomId))
      .where(userMessages)
      .groupBy(msgDay),
    db
      .select({ value: sql<number>`count(distinct ${chatRooms.userId})::int` })
      .from(messages)
      .innerJoin(chatRooms, eq(chatRooms.id, messages.roomId))
      .where(userMessages),
    db
      .select({ day: kstDayExpr(likes.createdAt), value: sql<number>`count(*)::int` })
      .from(likes)
      .where(and(eq(likes.characterId, id), gte(likes.createdAt, since)))
      .groupBy(kstDayExpr(likes.createdAt)),
    db
      .select({ day: kstDayExpr(comments.createdAt), value: sql<number>`count(*)::int` })
      .from(comments)
      .where(and(eq(comments.characterId, id), gte(comments.createdAt, since)))
      .groupBy(kstDayExpr(comments.createdAt)),
    db
      .select({ day: creatorEarnings.day, value: creatorEarnings.stars })
      .from(creatorEarnings)
      .where(and(eq(creatorEarnings.characterId, id), gte(creatorEarnings.day, days[0]))),
  ]);

  const chats = fill(days, chatRows.map((r) => ({ day: r.day, value: r.chats })));
  const users = fill(days, chatRows.map((r) => ({ day: r.day, value: r.users })));
  const stars = fill(days, earningRows);
  const sum = (points: DailyPoint[]) => points.reduce((a, p) => a + p.value, 0);
  const newLikes = likeRows.reduce((a, r) => a + Number(r.value), 0);
  const newComments = commentRows.reduce((a, r) => a + Number(r.value), 0);
  const name = character.name.trim() || "이름 없는 캐릭터";

  const tiles = [
    { icon: MessagesSquare, label: "누적 대화", value: compactNumber(character.chatCount), sub: `30일 ${sum(chats).toLocaleString()}회` },
    { icon: Users, label: "30일 대화한 사용자", value: compactNumber(uniqueUsers?.value ?? 0), sub: "같은 사람은 한 번만 세요" },
    { icon: Heart, label: "좋아요", value: compactNumber(character.likeCount), sub: `30일 +${newLikes.toLocaleString()}` },
    { icon: MessageCircle, label: "댓글", value: compactNumber(character.commentCount), sub: `30일 +${newComments.toLocaleString()}` },
    { icon: Star, label: `30일 ${STAR_NAME}`, value: compactNumber(sum(stars)), sub: "전날 대화분을 매일 정산해요" },
  ];

  const owner = character.creatorId === me.id;

  return (
    <>
      <section className={cn("flex flex-col gap-5 rounded-2xl p-4 sm:p-6", CARD)}>
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex min-w-0 items-center gap-3">
            <Link
              href="/my/characters"
              className="-ml-1.5 flex size-9 shrink-0 items-center justify-center rounded-full hover:bg-muted"
              aria-label="내 캐릭터로 돌아가기"
            >
              <ArrowLeft className="size-5" />
            </Link>
            <span className="aspect-[3/4] w-16 shrink-0 overflow-hidden rounded-lg bg-muted">
              {character.imageUrl ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={character.imageUrl} alt="" className="size-full object-cover" />
              ) : null}
            </span>
            <div className="flex min-w-0 flex-col gap-0.5">
              <h1 className="line-clamp-2 font-serif text-lg font-bold tracking-tight lg:text-2xl">{name}</h1>
              <p className="text-xs text-muted-foreground">
                캐릭터 통계 · 최근 {DAYS}일 <span className="inline-block">({days[0]} ~ {days[days.length - 1]}, 한국 시간)</span>
              </p>
            </div>
          </div>
          {/* 숫자를 보고 바로 고치거나, 작품을 보거나, 수익으로 넘어간다. 수정·수익은 제작자 본인에게만 보인다(관리자는 보기만) */}
          <div className="flex shrink-0 flex-wrap items-center gap-1.5">
            {owner && (
              <Button asChild variant="outline" size="sm" className="rounded-lg">
                <Link href={`/character/${character.id}/edit`} prefetch={false}>
                  <Pencil /> 수정
                </Link>
              </Button>
            )}
            <Button asChild variant="outline" size="sm" className="rounded-lg">
              <Link href={`/character/${character.id}`} prefetch={false}>
                <Eye /> 작품 보기
              </Link>
            </Button>
            {owner && (
              <Button asChild variant="outline" size="sm" className="rounded-lg">
                <Link href="/me/earnings">
                  <Star /> 수익
                </Link>
              </Button>
            )}
          </div>
        </div>

        {/* 휴대폰은 위 두 칸·아래 세 칸, 1024px 이상은 한 줄 다섯 칸 */}
        <ul className="grid grid-cols-1 gap-y-4 sm:grid-cols-6 border-t border-border/60 pt-5 lg:grid-cols-5 lg:divide-x lg:divide-border/60">
          {tiles.map((t, i) => (
            <li key={t.label} className={cn("flex min-w-0 flex-col gap-1 pr-2 lg:col-span-1 lg:px-5 lg:first:pl-0", i < 2 ? "sm:col-span-3" : "sm:col-span-2")}>
              <span className="flex min-w-0 items-center gap-1 text-xs text-muted-foreground">
                <t.icon aria-hidden className="size-3.5 shrink-0" /> <span className="truncate">{t.label}</span>
              </span>
              <span className="font-serif text-2xl font-bold tracking-tight tabular-nums lg:text-[28px]">{t.value}</span>
              <span className="text-xs leading-snug text-muted-foreground">{t.sub}</span>
            </li>
          ))}
        </ul>
      </section>

      {owner && (
        <Suspense fallback={<Skeleton className="h-40 rounded-2xl" />}>
          <SceneInsights id={id} />
        </Suspense>
      )}
      <div className="grid gap-5 lg:grid-cols-2">
        <DailyBarChart title="일별 대화 수" unit="회" points={chats} total={sum(chats)} className="lg:col-span-2" />
        <DailyBarChart title="일별 대화한 사용자" totalLabel="30일 순인원" unit="명" points={users} total={uniqueUsers?.value ?? 0} />
        <DailyBarChart title={`일별 ${STAR_NAME} 적립`} unit={STAR_NAME} points={stars} total={sum(stars)} />
      </div>
      <p className="text-xs leading-relaxed text-muted-foreground">
        대화 수는 사용자가 보낸 메시지 수예요. &lsquo;대화한 사용자&rsquo; 순인원은 30일 동안 한 번 이상 대화한 사람 수라 일별 값을 더한
        것과 다를 수 있어요. {STAR_NAME}은 다음 날 정산되어 오늘 값은 아직 0일 수 있어요.
      </p>
    </>
  );
}

function StatsSkeleton() {
  return (
    <div className="flex flex-col gap-5">
      <div className={cn("flex flex-col gap-5 rounded-2xl p-4 sm:p-6", CARD)}>
        <div className="flex items-center gap-3">
          <Skeleton className="aspect-[3/4] w-12 rounded-lg" />
          <div className="flex flex-col gap-2">
            <Skeleton className="h-5 w-40" />
            <Skeleton className="h-3 w-56" />
          </div>
        </div>
        <div className="grid grid-cols-2 gap-4 border-t border-border/60 pt-5 lg:grid-cols-5">
          {Array.from({ length: 5 }, (_, i) => (
            <Skeleton key={i} className="h-16 rounded-xl" />
          ))}
        </div>
      </div>
      <Skeleton className="h-64 rounded-2xl" />
      <div className="grid gap-5 lg:grid-cols-2">
        <Skeleton className="h-64 rounded-2xl" />
        <Skeleton className="h-64 rounded-2xl" />
      </div>
    </div>
  );
}
