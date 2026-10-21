import { Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { BadgeCheck, Clock, Crown, Sparkles } from "lucide-react";
import { GradeBadge, UserBadge } from "@/components/badges/user-badge";
import { CharacterCard, CharacterCardSkeleton } from "@/components/character/character-card";
import { AvatarImg } from "@/components/common/avatar-img";
import { LinkTabs } from "@/components/creator/link-tabs";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import { Skeleton } from "@/components/ui/skeleton";
import { EXCLUSIVE_LOCK_DAYS, POINT_NAME, STAR_NAME } from "@/lib/config";
import { CREATOR_GRADES, EXCLUSIVE_BONUS_RATE, creatorStats, gradeInfo, nextGrade, refreshCreatorGrade } from "@/lib/creator";
import { compactNumber } from "@/lib/format";
import { listCharacters } from "@/lib/queries/characters";
import { listOfficialCreators } from "@/lib/queries/creator";
import { gradeView } from "@/lib/queries/social";
import { getCurrentUser } from "@/lib/session";

export const metadata: Metadata = { title: "크리에이터 클럽" };

const TABS = ["club", "official", "exclusive"] as const;
type Tab = (typeof TABS)[number];

const percent = (rate: number) => `${Math.round(rate * 1000) / 10}%`;

export default function CreatorClubPage({ searchParams }: PageProps<"/creator-club">) {
  return (
    <div className="mx-auto flex w-full max-w-5xl flex-col gap-5 px-4 py-6 sm:px-6 sm:py-8">
      <div className="flex flex-col gap-1">
        <h1 className="text-xl font-bold">크리에이터 클럽</h1>
        <p className="text-sm text-muted-foreground">캐릭터를 만들고 사랑받을수록 등급이 오르고, 대화 수익 적립률도 함께 올라가요.</p>
      </div>
      <Suspense fallback={<ClubSkeleton />}>
        <ClubContent searchParams={searchParams} />
      </Suspense>
    </div>
  );
}

async function ClubContent({ searchParams }: { searchParams: PageProps<"/creator-club">["searchParams"] }) {
  const [query, viewer] = await Promise.all([searchParams, getCurrentUser()]);
  const tab: Tab = TABS.includes(query.tab as Tab) ? (query.tab as Tab) : "club";
  return (
    <>
      <LinkTabs
        active={tab}
        tabs={[
          { value: "club", label: "크리에이터 클럽", href: "/creator-club" },
          { value: "official", label: "공식 크리에이터", href: "/creator-club?tab=official" },
          { value: "exclusive", label: "드립 온리", href: "/creator-club?tab=exclusive" },
        ]}
      />
      {tab === "club" ? <ClubTab viewerId={viewer?.id ?? null} /> : tab === "official" ? <OfficialTab /> : <ExclusiveTab />}
    </>
  );
}

function ClubTab({ viewerId }: { viewerId: string | null }) {
  return (
    <div className="flex flex-col gap-5">
      {viewerId ? (
        <MyGradeCard userId={viewerId} />
      ) : (
        <section className="flex flex-col items-start gap-3 rounded-2xl border border-border/70 bg-card p-5">
          <p className="font-semibold">로그인하고 내 크리에이터 등급을 확인해 보세요</p>
          <Button asChild className="bg-brand rounded-full px-5 text-white">
            <Link href="/login?next=/creator-club">로그인</Link>
          </Button>
        </section>
      )}
      <GradeTable />
      <p className="flex items-start gap-2 rounded-xl bg-muted/40 p-3 text-xs leading-relaxed text-muted-foreground">
        <Clock className="mt-0.5 size-3.5 shrink-0" />
        등급은 매일 오전 9시(한국 시간)에 전날까지의 기록으로 갱신되고, 이 화면을 열 때도 다시 확인해요. 한 번 오른 등급은 내려가지 않아요.
        공식 크리에이터는 운영팀이 따로 선정해요.
      </p>
    </div>
  );
}

async function MyGradeCard({ userId }: { userId: string }) {
  const grade = await refreshCreatorGrade(userId);
  const stats = await creatorStats(userId);
  const info = gradeInfo(grade);
  const next = nextGrade(grade);
  const metrics = next
    ? [
        { label: "공개 캐릭터", value: stats.characters, goal: next.characters, unit: "개" },
        { label: "유료 대화", value: stats.paidChats, goal: next.paidChats, unit: "회" },
        { label: "팔로워", value: stats.followers, goal: next.followers, unit: "명" },
      ]
    : [];

  return (
    <section className="bg-brand relative overflow-hidden rounded-3xl p-5 text-white shadow-xl shadow-primary/15 sm:p-7">
      <div aria-hidden className="absolute -right-10 -top-16 size-56 rounded-full bg-white/10 blur-2xl" />
      <div className="relative flex flex-col gap-5">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div className="flex flex-col gap-1">
            <p className="text-sm font-medium text-white/80">나의 등급</p>
            <p className="flex items-center gap-2 text-3xl font-extrabold tracking-tight">
              <Crown className="size-7" />
              {info.id === "none" ? "아직 등급이 없어요" : info.label}
            </p>
            <p className="text-xs text-white/80">
              {info.id === "none" ? "캐릭터를 하나 공개하면 새싹 등급이 돼요." : `대화 수익 적립률 ${percent(info.rate)}`}
            </p>
          </div>
          <Button asChild variant="secondary" className="rounded-full bg-white/15 px-4 text-white hover:bg-white/25">
            <Link href="/me/earnings">수익 보기</Link>
          </Button>
        </div>
        {next ? (
          <div className="flex flex-col gap-3 rounded-2xl bg-black/15 p-4">
            <p className="text-sm font-semibold">{next.label} 등급까지</p>
            {metrics.map((m) => {
              const done = m.value >= m.goal;
              return (
                <div key={m.label} className="flex flex-col gap-1.5">
                  <div className="flex items-center justify-between text-xs">
                    <span className="text-white/85">{m.label}</span>
                    <span className="tabular-nums">
                      {done ? "달성" : `${m.value.toLocaleString()} / ${m.goal.toLocaleString()}${m.unit}`}
                    </span>
                  </div>
                  <Progress
                    value={m.goal === 0 ? 100 : Math.min(100, (m.value / m.goal) * 100)}
                    className="h-1.5 bg-white/20 [&>[data-slot=progress-indicator]]:bg-white"
                    aria-label={`${m.label} 진행률`}
                  />
                </div>
              );
            })}
          </div>
        ) : (
          <p className="rounded-2xl bg-black/15 p-4 text-sm">
            {info.id === "official" ? "공식 크리에이터로 활동 중이에요." : "최고 등급에 도달했어요. 멋진 활동 고마워요!"}
          </p>
        )}
      </div>
    </section>
  );
}

function GradeTable() {
  const grades = CREATOR_GRADES.filter((g) => g.id !== "none");
  return (
    <section className="flex flex-col gap-3 rounded-2xl border border-border/70 bg-card p-5 sm:p-6">
      <div className="flex flex-col gap-1">
        <h2 className="text-base font-semibold">등급별 조건과 혜택</h2>
        <p className="text-sm text-muted-foreground">
          세 가지 조건을 모두 채우면 다음 등급으로 올라가요. 적립률은 다른 사용자가 내 캐릭터와 대화하며 쓴 충전 {POINT_NAME}에 적용돼요.
        </p>
      </div>
      <div className="-mx-5 overflow-x-auto px-5 sm:mx-0 sm:px-0">
        <table className="w-full min-w-[34rem] text-sm">
          <thead>
            <tr className="border-b text-left text-xs text-muted-foreground">
              <th className="py-2 pr-3 font-medium">등급</th>
              <th className="py-2 pr-3 font-medium">공개 캐릭터</th>
              <th className="py-2 pr-3 font-medium">유료 대화</th>
              <th className="py-2 pr-3 font-medium">팔로워</th>
              <th className="py-2 pr-3 font-medium">적립률</th>
              <th className="py-2 font-medium">드립 온리</th>
            </tr>
          </thead>
          <tbody>
            {grades.map((g) => (
              <tr key={g.id} className="border-b border-border/60 last:border-0">
                <td className="py-2.5 pr-3">
                  <GradeBadge grade={{ id: g.id, label: g.label }} />
                </td>
                {g.id === "official" ? (
                  <td colSpan={3} className="py-2.5 pr-3 text-xs text-muted-foreground">
                    운영팀 선정 (파트너십)
                  </td>
                ) : (
                  <>
                    <td className="py-2.5 pr-3 tabular-nums">{g.characters.toLocaleString()}개</td>
                    <td className="py-2.5 pr-3 tabular-nums">{compactNumber(g.paidChats)}회</td>
                    <td className="py-2.5 pr-3 tabular-nums">{compactNumber(g.followers)}명</td>
                  </>
                )}
                <td className="py-2.5 pr-3 font-semibold tabular-nums">{percent(g.rate)}</td>
                <td className="py-2.5 tabular-nums text-amber-300">{percent(g.rate + EXCLUSIVE_BONUS_RATE)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <ul className="flex flex-col gap-1 text-xs leading-relaxed text-muted-foreground">
        <li>
          · 유료 대화는 다른 사용자가 전체 공개 중인 내 캐릭터와 대화하며 충전 {POINT_NAME}을 쓴 횟수예요. 내가 나눈 대화, 보너스 {POINT_NAME}만
          쓴 대화, 무료 모델·무제한 이용권처럼 {POINT_NAME}을 쓰지 않은 대화는 세지 않아요.
        </li>
        <li>· 드립 온리(단독 공개) 작품은 적립률이 {percent(EXCLUSIVE_BONUS_RATE)}p 더해져요.</li>
        <li>· 후원은 등급과 관계없이 수수료 30%를 뺀 금액이 {STAR_NAME}로 적립돼요.</li>
        <li>· 내가 만든 캐릭터와 내가 나눈 대화, 보너스 {POINT_NAME}으로 나눈 대화는 수익에서 빠져요.</li>
      </ul>
    </section>
  );
}

async function OfficialTab() {
  const viewer = await getCurrentUser();
  const creators = await listOfficialCreators(viewer);
  if (!creators.length) {
    return <p className="rounded-2xl border border-dashed p-10 text-center text-sm text-muted-foreground">아직 공식 크리에이터가 없어요.</p>;
  }
  const official = gradeView("official");
  return (
    <div className="flex flex-col gap-4">
      <p className="flex items-start gap-2 text-sm text-muted-foreground">
        <BadgeCheck className="mt-0.5 size-4 shrink-0 text-primary" />
        Drip Chat과 함께하는 공식 크리에이터예요. 정산 우대와 전담 지원을 받으며 꾸준히 작품을 선보여요.
      </p>
      <ul className="flex flex-col gap-3">
        {creators.map((c) => (
          <li key={c.id} className="flex flex-col gap-3 rounded-2xl border border-border/70 bg-card p-4">
            <Link href={`/creator/${c.id}`} className="flex min-w-0 items-center gap-3">
              <AvatarImg src={c.image} name={c.name} className="size-11" />
              <div className="flex min-w-0 flex-col gap-0.5">
                <p className="flex min-w-0 items-center gap-1.5 font-semibold">
                  <span className="truncate">{c.name}</span>
                  <UserBadge badge={c.badge} />
                  <GradeBadge grade={official} />
                </p>
                <p className="truncate text-xs text-muted-foreground">
                  팔로워 {compactNumber(c.followers)}
                  {c.bio && ` · ${c.bio}`}
                </p>
              </div>
            </Link>
            {c.characters.length > 0 && (
              <div className="grid grid-cols-3 gap-2 sm:gap-3">
                {c.characters.map((ch) => (
                  <CharacterCard key={ch.id} c={ch} />
                ))}
              </div>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}

async function ExclusiveTab() {
  const viewer = await getCurrentUser();
  const list = await listCharacters({ viewer, exclusiveOnly: true, sort: "popular", limit: 60 });
  return (
    <div className="flex flex-col gap-4">
      <section className="flex flex-col gap-1.5 rounded-2xl border border-amber-500/25 bg-amber-500/[0.06] p-4">
        <p className="flex items-center gap-2 text-sm font-semibold">
          <Sparkles className="size-4 text-amber-300" /> 드립 온리란?
        </p>
        <p className="text-xs leading-relaxed text-muted-foreground">
          Drip Chat에서만 만날 수 있는 단독 공개 작품이에요. 제작자는 적립률을 {percent(EXCLUSIVE_BONUS_RATE)}p 더 받고, 단독 공개를 켠 뒤{" "}
          {EXCLUSIVE_LOCK_DAYS}일 동안은 해제할 수 없어요. 캐릭터 편집의 공개 설정에서 켤 수 있어요.
        </p>
      </section>
      {list.length === 0 ? (
        <p className="rounded-2xl border border-dashed p-10 text-center text-sm text-muted-foreground">아직 드립 온리 작품이 없어요.</p>
      ) : (
        <div className="grid grid-cols-2 gap-x-3 gap-y-6 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5">
          {list.map((c) => (
            <CharacterCard key={c.id} c={c} />
          ))}
        </div>
      )}
    </div>
  );
}

function ClubSkeleton() {
  return (
    <>
      <Skeleton className="h-10 w-72" />
      <Skeleton className="h-64 w-full rounded-3xl" />
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {Array.from({ length: 4 }, (_, i) => (
          <CharacterCardSkeleton key={i} />
        ))}
      </div>
    </>
  );
}
