import { Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { BadgeCheck, Clock, Crown, Gem, Link2, Sparkles } from "lucide-react";
import { GradeBadge, UserBadge } from "@/components/badges/user-badge";
import { CharacterCard, CharacterCardSkeleton } from "@/components/character/character-card";
import { AvatarImg } from "@/components/common/avatar-img";
import { LinkTabs } from "@/components/creator/link-tabs";
import { ShareButton } from "@/components/creator/share-button";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import { Skeleton } from "@/components/ui/skeleton";
import {
  DONATION_STAR_RATE,
  DONATION_STAR_RATE_HIGH,
  EXCLUSIVE_LOCK_DAYS,
  FAN_REWARD_MONTHS,
  FAN_REWARD_RATE,
  FOUNDING_NAME,
  POINT_NAME,
  STAR_NAME,
  STAR_WON,
} from "@/lib/config";
import {
  CREATOR_GRADES,
  EXCLUSIVE_BONUS_RATE,
  EXCLUSIVE_NEW_BONUS_RATE,
  EXCLUSIVE_NEW_DAYS,
  FOUNDING_BONUS_RATE,
  creatorStats,
  gradeInfo,
  nextGrade,
  refreshCreatorGrade,
} from "@/lib/creator";
import { CLOSED_BETA_COHORT, hasFoundingRateBonus } from "@/lib/creator-rates";
import { FOUNDING_ACTIVITY_DAYS, FOUNDING_LABEL, FOUNDING_REST_AFTER } from "@/lib/founding";
import { compactNumber } from "@/lib/format";
import { listCharacters } from "@/lib/queries/characters";
import { getFanStats, getFoundingInfo, IP_TRACK_GOALS, listIpTrackProgress, listOfficialCreators } from "@/lib/queries/creator";
import { ensureReferralCode } from "@/lib/queries/wallet";
import { gradeView } from "@/lib/queries/social";
import { getCurrentUser } from "@/lib/session";

export const metadata: Metadata = { title: "제작자 클럽" };

const TABS = ["club", "official", "exclusive"] as const;
type Tab = (typeof TABS)[number];

const percent = (rate: number) => `${Math.round(rate * 1000) / 10}%`;

export default function CreatorClubPage({ searchParams }: PageProps<"/creator-club">) {
  return (
    <div className="mx-auto flex w-full max-w-5xl flex-col gap-5 px-4 py-6 sm:px-6 sm:py-8">
      <div className="flex flex-col gap-1">
        <h1 className="text-xl font-bold">제작자 클럽</h1>
        <p className="text-sm text-muted-foreground">캐릭터를 만들고 사랑받을수록 등급이 오르고, 대화 수익 배분율도 함께 올라가요.</p>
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
          { value: "club", label: "제작자 클럽", href: "/creator-club" },
          { value: "official", label: "오리지널 제작자", href: "/creator-club?tab=official" },
          { value: "exclusive", label: "아른 온리", href: "/creator-club?tab=exclusive" },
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
        <>
          <MyGradeCard userId={viewerId} />
          <FoundingCard userId={viewerId} />
          <FanLinkCard userId={viewerId} />
          <IpTrackCard userId={viewerId} />
        </>
      ) : (
        <section className="flex flex-col items-start gap-3 rounded-2xl border border-border/70 bg-card p-5">
          <p className="font-semibold">로그인하고 내 제작자 등급을 확인해 보세요</p>
          <Button asChild className="bg-brand rounded-full px-5 text-white">
            <Link href="/login?next=/creator-club">로그인</Link>
          </Button>
        </section>
      )}
      <GradeTable />
      <p className="flex items-start gap-2 rounded-xl bg-muted/40 p-3 text-xs leading-relaxed text-muted-foreground">
        <Clock className="mt-0.5 size-3.5 shrink-0" />
        등급은 매일 오전 9시(한국 시간)에 전날까지의 기록으로 갱신되고, 이 화면을 열 때도 다시 확인해요. 한 번 오른 등급은 내려가지 않아요.
        오리지널 제작자는 운영팀이 따로 선정해요. 배분율을 낮추는 변경은 60일 전에 알리고 6개월 동안 미뤄 적용해요.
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
              {info.id === "none" ? `캐릭터를 하나 공개하면 ${CREATOR_GRADES[1].label} 등급이 돼요.` : `대화 수익 배분율 ${percent(info.rate)}`}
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
            {info.id === "official" ? "오리지널 제작자로 활동 중이에요." : "최고 등급에 도달했어요. 멋진 활동 고마워요!"}
          </p>
        )}
      </div>
    </section>
  );
}

/** 베타 제작자(코드 이름 founding) 상태와 유지 조건 (lib/founding.ts). 대상이 아니면 그리지 않는다 */
async function FoundingCard({ userId }: { userId: string }) {
  const info = await getFoundingInfo(userId);
  if (!info) return null;
  const closedBeta = info.cohort === CLOSED_BETA_COHORT;
  const bonus = hasFoundingRateBonus(info.status, info.cohort);
  return (
    <section className="flex flex-col gap-2 rounded-2xl border border-sky-500/30 bg-sky-500/[0.06] p-5">
      <p className="flex items-center gap-2 font-semibold">
        <Gem className="size-4 text-sky-300" />
        {FOUNDING_NAME}
        {info.cohort ? ` ${info.cohort}기` : ""} · {FOUNDING_LABEL[info.status]}
      </p>
      {info.status === "revoked" ? (
        <p className="text-sm text-muted-foreground">운영 정책 위반으로 {FOUNDING_NAME} 혜택이 끝났어요.</p>
      ) : (
        <>
          <p className="text-sm text-muted-foreground">
            {bonus
              ? `일반·아른 온리 작품 모두 배분율 ${percent(FOUNDING_BONUS_RATE)}p 가산, ${FOUNDING_NAME} 배지를 서비스 운영 기간 동안 받아요.`
              : "혜택이 잠시 멈춰 있어요. 공개 캐릭터를 업데이트하거나 신작을 공개하면 다음 달 1일에 자동으로 다시 시작해요."}
          </p>
          {closedBeta ? (
            <p className="text-xs text-muted-foreground">
              클로즈베타 제작자는 유지 조건이 없어요. 작품 업데이트를 쉬어도 기존 작품과 앞으로 공개할 작품 모두 계속 받아요.
            </p>
          ) : (
            <p className="text-xs text-muted-foreground">
              유지 조건: 매월 1일, 최근 {FOUNDING_ACTIVITY_DAYS}일 안에 전체 공개 캐릭터 수정 등록 또는 신작 공개 1회 이상 ·{" "}
              {info.activeRecently
                ? "지금 조건을 채우고 있어요"
                : `지금은 조건을 채우지 못했어요(연속 ${info.missMonths}개월, ${FOUNDING_REST_AFTER}개월이면 휴식 중)`}
            </p>
          )}
        </>
      )}
    </section>
  );
}

/** 팬 유입 링크: 내 초대 링크로 가입한 사람이 결제하면 첫 결제부터 6개월 동안 결제액의 5%를 스타로 받는다 (lib/referrals.ts) */
async function FanLinkCard({ userId }: { userId: string }) {
  const [code, stats] = await Promise.all([ensureReferralCode(userId), getFanStats(userId)]);
  return (
    <section className="flex flex-col gap-3 rounded-2xl border border-border/70 bg-card p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="flex items-center gap-2 font-semibold">
          <Link2 className="size-4 text-primary" /> 팬 유입 링크
        </p>
        <ShareButton path={`/invite/${code}`} title="아른 초대" text="내 캐릭터를 만나러 와 주세요" />
      </div>
      <p className="text-sm text-muted-foreground">
        이 링크로 가입한 팬이 결제하면 첫 결제부터 {FAN_REWARD_MONTHS}개월 동안 결제액의 {Math.round(FAN_REWARD_RATE * 100)}%를 {STAR_NAME}으로
        드려요(제작자 등급이 있을 때). 친구 초대 보상도 함께 받아요.
      </p>
      <p className="text-xs text-muted-foreground tabular-nums">
        가입 {stats.joined.toLocaleString()}명 · 보상 기간 중 {stats.active.toLocaleString()}명 · 이번 달 팬 유입 {stats.monthStars.toLocaleString()}
        {STAR_NAME}
      </p>
    </section>
  );
}

/** ICONS IP 사업화 트랙 진행도: 이번 달 기준, 3개월 연속 모두 채우면 분기 선정 대상 (정책안 v2.8 3.3) */
async function IpTrackCard({ userId }: { userId: string }) {
  const items = await listIpTrackProgress(userId);
  if (!items.length) return null;
  const goals = [
    { key: "likes", label: "누적 좋아요", goal: IP_TRACK_GOALS.likes, unit: "" },
    { key: "monthPaidSpent", label: `이번 달 유료 ${POINT_NAME}`, goal: IP_TRACK_GOALS.paidSpent, unit: "" },
    { key: "monthChatUsers", label: "이번 달 대화한 사람", goal: IP_TRACK_GOALS.chatUsers, unit: "명" },
  ] as const;
  return (
    <section className="flex flex-col gap-3 rounded-2xl border border-border/70 bg-card p-5">
      <div className="flex flex-col gap-1">
        <p className="flex items-center gap-2 font-semibold">
          <Sparkles className="size-4 text-amber-300" /> IP 사업화 트랙 진행도
        </p>
        <p className="text-xs leading-relaxed text-muted-foreground">
          세 조건을 3개월 연속 모두 채우고 최근 6개월 제재가 없는 창작 캐릭터(2차 창작·실존 인물 제외)는 분기마다 굿즈 사업화를 검토해요. 저작권은
          제작자에게 있어요.
        </p>
      </div>
      <ul className="flex flex-col divide-y">
        {items.slice(0, 10).map((c) => (
          <li key={c.id} className="flex flex-col gap-2 py-3">
            <Link href={`/character/${c.id}`} className="truncate text-sm font-medium hover:underline">
              {c.name}
            </Link>
            <div className="grid gap-2 sm:grid-cols-3">
              {goals.map((g) => {
                const value = c[g.key];
                return (
                  <div key={g.key} className="flex flex-col gap-1">
                    <div className="flex justify-between text-[11px] text-muted-foreground tabular-nums">
                      <span>{g.label}</span>
                      <span>
                        {compactNumber(value)} / {compactNumber(g.goal)}
                        {g.unit}
                      </span>
                    </div>
                    <Progress value={Math.min(100, (value / g.goal) * 100)} className="h-1.5" aria-label={`${g.label} 진행률`} />
                  </div>
                );
              })}
            </div>
          </li>
        ))}
      </ul>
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
          세 가지 조건을 모두 채우면 다음 등급으로 올라가요. 배분율은 다른 사용자가 내 캐릭터와 대화하며 쓴 충전 {POINT_NAME}에 적용돼요.
          적립한 {STAR_NAME}은 {POINT_NAME}으로 1:1 교환하거나, 1{STAR_NAME} = {STAR_WON}원으로 현금 정산할 수 있어요.
        </p>
      </div>
      <div className="-mx-5 overflow-x-auto px-5 sm:mx-0 sm:px-0">
        <table className="w-full min-w-[42rem] text-sm">
          <thead>
            <tr className="text-left text-xs text-muted-foreground">
              <th rowSpan={2} className="border-b py-2 pr-3 align-bottom font-medium">
                등급
              </th>
              <th rowSpan={2} className="border-b py-2 pr-3 align-bottom font-medium">
                공개 캐릭터
              </th>
              <th rowSpan={2} className="border-b py-2 pr-3 align-bottom font-medium">
                유료 대화
              </th>
              <th rowSpan={2} className="border-b py-2 pr-3 align-bottom font-medium">
                팔로워
              </th>
              <th colSpan={2} className="pt-2 pr-3 font-medium">
                일반 작품
              </th>
              <th colSpan={2} className="pt-2 font-medium text-amber-300/80">
                아른 온리 작품
              </th>
            </tr>
            <tr className="border-b text-left text-[11px] text-muted-foreground">
              <th className="pb-2 pr-3 font-normal">기본</th>
              <th className="pb-2 pr-3 font-normal text-sky-300/80">{FOUNDING_NAME}</th>
              <th className="pb-2 pr-3 font-normal">기본</th>
              <th className="pb-2 font-normal text-sky-300/80">{FOUNDING_NAME}</th>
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
                    운영팀 지정
                  </td>
                ) : (
                  <>
                    <td className="py-2.5 pr-3 tabular-nums">{g.characters.toLocaleString()}개</td>
                    <td className="py-2.5 pr-3 tabular-nums">{compactNumber(g.paidChats)}회</td>
                    <td className="py-2.5 pr-3 tabular-nums">{compactNumber(g.followers)}명</td>
                  </>
                )}
                <td className="py-2.5 pr-3 font-semibold tabular-nums">{percent(g.rate)}</td>
                <td className="py-2.5 pr-3 tabular-nums text-sky-300">{percent(g.rate + FOUNDING_BONUS_RATE)}</td>
                <td className="py-2.5 pr-3 tabular-nums text-amber-300">{percent(g.rate + EXCLUSIVE_BONUS_RATE)}</td>
                <td className="py-2.5 tabular-nums text-sky-300">{percent(g.rate + EXCLUSIVE_BONUS_RATE + FOUNDING_BONUS_RATE)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <ul className="flex flex-col gap-1 text-xs leading-relaxed text-muted-foreground">
        <li>
          · 유료 대화는 다른 사용자가 전체 공개 중인 내 캐릭터와 대화하며 충전 {POINT_NAME}을 쓴 횟수예요. 내가 나눈 대화, 보너스 {POINT_NAME}만
          쓴 대화, 무제한 이용권처럼 {POINT_NAME}을 쓰지 않은 대화는 세지 않아요.
        </li>
        <li>
          · 아른 온리(단독 공개) 작품은 배분율이 {percent(EXCLUSIVE_BONUS_RATE)}p 더해지고, 공개 후 {EXCLUSIVE_NEW_DAYS}일 동안은{" "}
          {percent(EXCLUSIVE_NEW_BONUS_RATE)}p를 더 받아요. 다른 플랫폼에 공지하라고 요구하지 않아요.
        </li>
        <li>
          · {FOUNDING_NAME}는 일반·아른 온리 작품 모두 배분율이 {percent(FOUNDING_BONUS_RATE)}p 더해져요. 클로즈베타 참여 제작자는 서비스 운영
          기간 동안 계속, 출시 초기 선착순 제작자는 활동 중인 동안 받아요.
        </li>
        <li>
          · 후원은 후원액의 {percent(DONATION_STAR_RATE)}(베스트 등급 이상 {percent(DONATION_STAR_RATE_HIGH)})가 {STAR_NAME}으로 적립돼요.
        </li>
        <li>· 내가 만든 캐릭터와 내가 나눈 대화, 보너스·개발용 {POINT_NAME}으로 나눈 대화, 이미지에 쓴 {POINT_NAME}은 수익에서 빠져요.</li>
      </ul>
    </section>
  );
}

async function OfficialTab() {
  const viewer = await getCurrentUser();
  const creators = await listOfficialCreators(viewer);
  if (!creators.length) {
    return <p className="rounded-2xl border border-dashed p-10 text-center text-sm text-muted-foreground">아직 오리지널 제작자가 없어요.</p>;
  }
  const official = gradeView("official");
  return (
    <div className="flex flex-col gap-4">
      <p className="flex items-start gap-2 text-sm text-muted-foreground">
        <BadgeCheck className="mt-0.5 size-4 shrink-0 text-primary" />
        아른과 함께하는 오리지널 제작자예요. 정산 우대와 전담 지원을 받으며 꾸준히 작품을 선보여요.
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
          <Sparkles className="size-4 text-amber-300" /> 아른 온리란?
        </p>
        <p className="text-xs leading-relaxed text-muted-foreground">
          아른에서만 만날 수 있는 단독 공개 작품이에요. 제작자는 배분율을 {percent(EXCLUSIVE_BONUS_RATE)}p(공개 후 {EXCLUSIVE_NEW_DAYS}일은{" "}
          {percent(EXCLUSIVE_BONUS_RATE + EXCLUSIVE_NEW_BONUS_RATE)}p) 더 받고, 단독 공개를 켠 뒤{" "}
          {EXCLUSIVE_LOCK_DAYS}일 동안은 해제할 수 없어요. 캐릭터 편집의 공개 설정에서 켤 수 있어요.
        </p>
      </section>
      {list.length === 0 ? (
        <p className="rounded-2xl border border-dashed p-10 text-center text-sm text-muted-foreground">아직 아른 온리 작품이 없어요.</p>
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
