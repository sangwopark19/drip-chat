import { Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { and, eq, gte, sql } from "drizzle-orm";
import { ArrowLeft, Heart, MessageCircle, MessagesSquare, Star, Users } from "lucide-react";
import { DailyBarChart, type DailyPoint } from "@/components/my-characters/daily-bar-chart";
import { Skeleton } from "@/components/ui/skeleton";
import { db } from "@/db";
import { characters, chatRooms, comments, creatorEarnings, likes, messages } from "@/db/schema";
import { STAR_NAME } from "@/lib/config";
import { compactNumber } from "@/lib/format";
import { kstDay, shiftDay } from "@/lib/points";
import { requireUser } from "@/lib/session";

export const metadata: Metadata = { title: "캐릭터 통계" };

const DAYS = 30;

export default function CharacterStatsPage({ params }: PageProps<"/my/characters/[id]/stats">) {
  return (
    <div className="mx-auto flex w-full max-w-4xl flex-col gap-5 px-4 py-6 sm:px-6 sm:py-8">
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
      imageUrl: sql<string | null>`${characters.images}->0->>'url'`,
      creatorId: characters.creatorId,
      status: characters.status,
      chatCount: characters.chatCount,
      likeCount: characters.likeCount,
      commentCount: characters.commentCount,
    })
    .from(characters)
    .where(eq(characters.id, id));
  if (!character || character.status === "deleted" || (character.creatorId !== me.id && me.role !== "admin")) notFound();

  const days = lastDays();
  const since = new Date(`${days[0]}T00:00:00+09:00`);
  const msgDay = kstDayExpr(messages.createdAt);
  const userMessages = and(
    eq(chatRooms.characterId, id),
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

  return (
    <>
      <div className="flex items-center gap-3">
        <Link
          href="/my/characters"
          className="flex size-9 shrink-0 items-center justify-center rounded-full hover:bg-muted"
          aria-label="내 캐릭터로 돌아가기"
        >
          <ArrowLeft className="size-5" />
        </Link>
        <span className="size-11 shrink-0 overflow-hidden rounded-xl bg-muted">
          {character.imageUrl ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={character.imageUrl} alt="" className="size-full object-cover" />
          ) : null}
        </span>
        <div className="flex min-w-0 flex-col">
          <h1 className="truncate text-lg font-bold">{name}</h1>
          <p className="text-xs text-muted-foreground">
            캐릭터 통계 · 최근 {DAYS}일 ({days[0]} ~ {days[days.length - 1]}, 한국 시간)
          </p>
        </div>
      </div>

      <ul className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-5">
        {tiles.map((t) => (
          <li key={t.label} className="flex flex-col gap-1 rounded-2xl border border-border/70 bg-card p-3.5">
            <span className="flex items-center gap-1 text-xs text-muted-foreground">
              <t.icon className="size-3.5" /> {t.label}
            </span>
            <span className="text-xl font-bold tabular-nums">{t.value}</span>
            <span className="text-[11px] text-muted-foreground">{t.sub}</span>
          </li>
        ))}
      </ul>

      <DailyBarChart title="일별 대화 수" unit="회" points={chats} total={sum(chats)} />
      <DailyBarChart title="일별 대화한 사용자" unit="명" points={users} total={uniqueUsers?.value ?? 0} />
      <DailyBarChart title={`일별 ${STAR_NAME} 적립`} unit={STAR_NAME} points={stars} total={sum(stars)} />
      <p className="text-xs leading-relaxed text-muted-foreground">
        대화 수는 사용자가 보낸 메시지 수예요. &lsquo;대화한 사용자&rsquo; 합계는 30일 동안 한 번 이상 대화한 사람 수라 일별 값을 더한
        것과 다를 수 있어요. {STAR_NAME}는 다음 날 정산되어 오늘 값은 아직 0일 수 있어요.
      </p>
    </>
  );
}

function StatsSkeleton() {
  return (
    <div className="flex flex-col gap-5">
      <Skeleton className="h-12 w-64 rounded-xl" />
      <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-5">
        {Array.from({ length: 5 }, (_, i) => (
          <Skeleton key={i} className="h-24 rounded-2xl" />
        ))}
      </div>
      <Skeleton className="h-56 rounded-2xl" />
      <Skeleton className="h-56 rounded-2xl" />
    </div>
  );
}
