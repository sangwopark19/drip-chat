import { ordinaryRoom } from "@/lib/chat/room-mode";
import { Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { and, eq, gte, sql } from "drizzle-orm";
import { Eye, Heart, MessageCircle, MessagesSquare, Pencil, Star, Users, type LucideIcon } from "lucide-react";
import { CARD } from "@/components/home/home-sections";
import { PageFrame, PageHeader } from "@/components/layout/page-header";
import { SceneInsights } from "@/components/my-characters/scene-insights";
import { DailyBarChart, type DailyPoint } from "@/components/my-characters/daily-bar-chart";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { db } from "@/db";
import { characters, chatRooms, comments, creatorEarnings, likes, messages } from "@/db/schema";
import { publicLikeCount } from "@/lib/like-counts";
import { STAR_NAME } from "@/lib/config";
import { compactNumber } from "@/lib/format";
import { kstDay, shiftDay } from "@/lib/points";
import { requireUser } from "@/lib/session";
import { cn } from "@/lib/utils";

export const metadata: Metadata = { title: "작품 통계", robots: { index: false, follow: false } };

const DAYS = 30;

/*
 * 작품 통계. 작품 한 줄 → 최근 30일 숫자 → 일별 막대 그래프 → 누적 숫자 → 방문 흐름 순서다.
 * 기간 숫자와 누적 숫자가 섞여 읽히지 않게 묶음을 나눈다.
 */
export default function CharacterStatsPage({ params }: PageProps<"/my/characters/[id]/stats">) {
  return (
    <PageFrame>
      <PageHeader title="작품 통계" back={{ href: "/my/characters", label: "내 작품" }} />
      <Suspense fallback={<StatsSkeleton />}>
        <CharacterStats params={params} />
      </Suspense>
    </PageFrame>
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
  const name = character.name.trim() || "이름 없는 작품";
  const owner = character.creatorId === me.id;

  const recent: Figure[] = [
    { icon: MessagesSquare, label: "대화", value: sum(chats), unit: "회" },
    { icon: Users, label: "대화한 사용자", value: uniqueUsers?.value ?? 0, unit: "명" },
    { icon: Heart, label: "새 좋아요", value: newLikes, unit: "개" },
    { icon: MessageCircle, label: "새 댓글", value: newComments, unit: "개" },
    { icon: Star, label: `적립 ${STAR_NAME}`, value: sum(stars), unit: "" },
  ];
  const totals: Figure[] = [
    { icon: MessagesSquare, label: "대화", value: character.chatCount, unit: "회" },
    { icon: Heart, label: "좋아요", value: character.likeCount, unit: "개" },
    { icon: MessageCircle, label: "댓글", value: character.commentCount, unit: "개" },
  ];

  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3">
        <div className="flex min-w-0 items-center gap-3">
          <span className="aspect-[3/4] w-12 shrink-0 overflow-hidden rounded-lg bg-muted">
            {character.imageUrl ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={character.imageUrl} alt="" className="size-full object-cover" />
            ) : null}
          </span>
          <p className="line-clamp-2 min-w-0 text-title [overflow-wrap:anywhere]">{name}</p>
        </div>
        {/* 숫자를 보고 바로 고치거나, 작품을 보거나, 수익으로 넘어간다. 수정·수익은 제작자 본인에게만 보인다(관리자는 보기만) */}
        <div className="flex flex-wrap items-center gap-2">
          {owner && (
            <Button asChild variant="outline" size="lg" className="px-4">
              <Link href={`/character/${character.id}/edit`} prefetch={false}>
                <Pencil aria-hidden /> 수정
              </Link>
            </Button>
          )}
          <Button asChild variant="outline" size="lg" className="px-4">
            <Link href={`/character/${character.id}`} prefetch={false}>
              <Eye aria-hidden /> 작품 보기
            </Link>
          </Button>
          {owner && (
            <Button asChild variant="outline" size="lg" className="px-4">
              <Link href="/me/earnings">
                <Star aria-hidden /> 수익
              </Link>
            </Button>
          )}
        </div>
      </div>

      <Figures title={`최근 ${DAYS}일`} note={`${days[0]} ~ ${days[days.length - 1]}, 한국 시간`} items={recent} className="sm:grid-cols-3 lg:grid-cols-5" />

      <div className="grid items-start gap-3 lg:grid-cols-2">
        <DailyBarChart title="일별 대화 수" unit="회" points={chats} total={sum(chats)} className="lg:col-span-2" />
        <DailyBarChart title="일별 대화한 사용자" totalLabel="30일 순인원" unit="명" points={users} total={uniqueUsers?.value ?? 0} />
        <DailyBarChart title={`일별 ${STAR_NAME} 적립`} unit={STAR_NAME} points={stars} total={sum(stars)} />
      </div>
      <p className="max-w-read text-label text-muted-foreground">
        대화 수는 사용자가 보낸 메시지 수예요. &lsquo;대화한 사용자&rsquo; 순인원은 30일 동안 한 번 이상 대화한 사람 수라 일별 값을 더한
        것과 다를 수 있어요. {STAR_NAME}은 다음 날 정산되어 오늘 값은 아직 0일 수 있어요.
      </p>

      <Figures title="누적" items={totals} className="grid-cols-3" />

      {owner && (
        <Suspense fallback={<Skeleton className="h-11 rounded-card" />}>
          <SceneInsights id={id} />
        </Suspense>
      )}
    </>
  );
}

type Figure = { icon: LucideIcon; label: string; value: number; unit: string };

/** 숫자 묶음 하나. 기간이 다른 숫자는 묶음을 따로 둔다 */
function Figures({ title, note, items, className }: { title: string; note?: string; items: Figure[]; className?: string }) {
  return (
    <section aria-label={title} className={cn("flex flex-col gap-3 rounded-card p-4 sm:p-5", CARD)}>
      <div className="flex flex-wrap items-baseline justify-between gap-x-3">
        <h2 className="text-title">{title}</h2>
        {note && <p className="text-label tabular-nums text-muted-foreground">{note}</p>}
      </div>
      <dl className={cn("grid grid-cols-2 gap-x-4 gap-y-3", className)}>
        {items.map((t) => (
          <div key={t.label} className="flex min-w-0 flex-col">
            <dt className="flex min-w-0 items-center gap-1 text-label text-muted-foreground">
              <t.icon aria-hidden className="size-3.5 shrink-0" /> <span className="truncate">{t.label}</span>
            </dt>
            <dd className="text-page tabular-nums">
              {compactNumber(t.value)}
              {t.unit && <span className="ml-0.5 text-sub font-normal tracking-normal text-muted-foreground">{t.unit}</span>}
            </dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

function StatsSkeleton() {
  return (
    <div aria-busy className="flex flex-col gap-3">
      <div className="flex items-center gap-3">
        <Skeleton className="aspect-[3/4] w-12 rounded-lg" />
        <Skeleton className="h-6 w-40" />
      </div>
      <Skeleton className="h-52 rounded-card lg:h-32" />
      <Skeleton className="h-64 rounded-card" />
      <div className="grid gap-3 lg:grid-cols-2">
        <Skeleton className="h-64 rounded-card" />
        <Skeleton className="h-64 rounded-card" />
      </div>
    </div>
  );
}
