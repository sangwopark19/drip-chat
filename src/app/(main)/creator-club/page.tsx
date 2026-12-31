import { Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { BadgeCheck, Check, ChevronDown, ChevronRight, Clock, Crown, Gem } from "lucide-react";
import { GradeBadge, UserBadge } from "@/components/badges/user-badge";
import { AvatarImg } from "@/components/common/avatar-img";
import { LinkTabs } from "@/components/creator/link-tabs";
import { ShareButton } from "@/components/creator/share-button";
import { EmptyState } from "@/components/discover/section";
import { CoverGrid } from "@/components/discover/tab-board";
import { CARD, CoverCard } from "@/components/home/home-sections";
import { PageFrame, PageHeader } from "@/components/layout/page-header";
import { Section } from "@/components/me/section";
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
import { hasBetaCreatorGrant } from "@/lib/beta-creator-crowns";
import { CLOSED_BETA_COHORT, hasFoundingRateBonus } from "@/lib/creator-rates";
import { FOUNDING_ACTIVITY_DAYS, FOUNDING_LABEL, FOUNDING_REST_AFTER } from "@/lib/founding";
import { compactNumber } from "@/lib/format";
import { listCharacters } from "@/lib/queries/characters";
import { getFanStats, getFoundingInfo, IP_TRACK_GOALS, listIpTrackProgress, listOfficialCreators } from "@/lib/queries/creator";
import { ensureReferralCode } from "@/lib/queries/wallet";
import { gradeView } from "@/lib/queries/social";
import { getCurrentUser } from "@/lib/session";
import { cn } from "@/lib/utils";

export const metadata: Metadata = { title: "제작자 클럽" };

const TABS = ["club", "official", "exclusive"] as const;
type Tab = (typeof TABS)[number];

const percent = (rate: number) => `${Math.round(rate * 1000) / 10}%`;

/*
 * 제작자 클럽. 수익 화면(me/earnings)과 같은 배치·카드 결이다:
 * 휴대폰은 내 등급 → 내용 한 줄, 1024px 이상은 왼쪽에 내용(베타 제작자·팬 유입·IP 트랙·등급표), 오른쪽에 내 등급 카드를 따라오게 고정한다.
 * 왼쪽 칸은 1024~1280px에서 좁아지므로 칸 안 부품(등급표·IP 트랙)은 화면 폭이 아니라 카드 폭(@container)으로 나눈다.
 */
export default function CreatorClubPage({ searchParams }: PageProps<"/creator-club">) {
  return (
    <PageFrame className="gap-4">
      <PageHeader title="제작자 클럽" description="캐릭터를 만들고 사랑받을수록 등급이 오르고, 대화 수익 배분율도 함께 올라가요." />
      <Suspense fallback={<ClubSkeleton />}>
        <ClubContent searchParams={searchParams} />
      </Suspense>
    </PageFrame>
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

const GRID = "grid gap-4 lg:grid-cols-[minmax(0,1fr)_320px] lg:items-start lg:gap-6";
/** 내 등급: 휴대폰은 맨 위, 넓은 화면은 오른쪽 칸에 머리 아래로 따라온다 */
const ASIDE = "lg:sticky lg:top-[calc(var(--header-height)+1.5rem)] lg:col-start-2 lg:row-start-1";
const MAIN = "flex min-w-0 flex-col gap-4 lg:col-start-1 lg:row-start-1";

async function ClubTab({ viewerId }: { viewerId: string | null }) {
  const grade = viewerId ? await refreshCreatorGrade(viewerId) : null;
  return (
    <div className={GRID}>
      <div className={ASIDE}>{viewerId && grade ? <MyGradeCard userId={viewerId} grade={grade} /> : <LoginCard />}</div>
      <div className={MAIN}>
        {viewerId && (
          <>
            <FoundingCard userId={viewerId} />
            <FanLinkCard userId={viewerId} />
            <IpTrackCard userId={viewerId} />
          </>
        )}
        <GradeTable current={grade} />
        <p className="flex items-start gap-2 text-label leading-relaxed text-muted-foreground">
          <Clock aria-hidden className="mt-0.5 size-3.5 shrink-0" />
          <span>
            등급은 매일 오전 9시(한국 시간)에 전날까지의 기록으로 갱신되고, 이 화면을 열 때도 다시 확인해요. 한 번 오른 등급은 내려가지 않아요.
            오리지널 제작자는 운영팀이 따로 선정해요. 배분율을 낮추는 변경은 60일 전에 알리고 6개월 동안 미뤄 적용해요.
          </span>
        </p>
        {viewerId && <BetaGrantLink userId={viewerId} />}
      </div>
    </div>
  );
}

/** 클로즈베타 제작자 지원금 수령으로 가는 길. 이미 받은 계정에는 보이지 않는다(선정 여부는 회원 화면에 드러내지 않는다) */
async function BetaGrantLink({ userId }: { userId: string }) {
  if (await hasBetaCreatorGrant(userId)) return null;
  return (
    <Link href="/beta/creator" className={cn("flex min-h-12 items-center gap-2 rounded-card px-4 text-body", CARD)}>
      <span className="min-w-0 flex-1">클로즈베타 제작자 30,000크라운 받기</span>
      <ChevronRight aria-hidden className="size-4 shrink-0 text-muted-foreground" />
    </Link>
  );
}

const CARD_HEAD = "flex items-center gap-1.5 text-sub font-medium text-muted-foreground";

function LoginCard() {
  return (
    <section aria-label="나의 등급" className={cn("flex flex-col gap-4 rounded-card p-4 sm:p-5", CARD)}>
      <p className={CARD_HEAD}>
        <Crown aria-hidden className="size-4 text-primary" />
        나의 등급
      </p>
      <p className="text-title break-keep">로그인하고 내 제작자 등급을 확인해 보세요</p>
      <Button asChild size="cta">
        <Link href="/login?next=/creator-club">로그인</Link>
      </Button>
    </section>
  );
}

async function MyGradeCard({ userId, grade }: { userId: string; grade: string }) {
  const stats = await creatorStats(userId);
  const info = gradeInfo(grade);
  const next = nextGrade(grade);
  const none = info.id === "none";
  const metrics = next
    ? [
        { label: "공개 캐릭터", value: stats.characters, goal: next.characters, unit: "개" },
        { label: "유료 대화", value: stats.paidChats, goal: next.paidChats, unit: "회" },
        { label: "팔로워", value: stats.followers, goal: next.followers, unit: "명" },
      ]
    : [];

  return (
    <section aria-label="나의 등급" className={cn("flex flex-col gap-5 rounded-card p-4 sm:p-5", CARD)}>
      <div className="flex flex-col gap-1">
        <div className="flex items-center justify-between gap-3">
          <p className={CARD_HEAD}>
            <Crown aria-hidden className="size-4 text-primary" />
            나의 등급
          </p>
          <Button asChild variant="outline" size="lg" className="px-4">
            <Link href="/me/earnings">수익 보기</Link>
          </Button>
        </div>
        <p className={none ? "text-page" : "text-display"}>
          {none ? "아직 등급이 없어요" : info.label}
        </p>
        <p className="text-sub text-muted-foreground">
          {none ? (
            `캐릭터를 하나 공개하면 ${CREATOR_GRADES[1].label} 등급이 돼요.`
          ) : (
            <>
              대화 수익 배분율 <span className="font-semibold text-primary">{percent(info.rate)}</span>
            </>
          )}
        </p>
      </div>
      {next ? (
        <div className="flex flex-col gap-3.5 border-t border-border/60 pt-4">
          <p className="text-body font-semibold">{next.label} 등급까지</p>
          {metrics.map((m) => {
            const done = m.value >= m.goal;
            return (
              <div key={m.label} className="flex flex-col gap-1.5">
                <div className="flex items-center justify-between gap-2 text-xs">
                  <span className="text-muted-foreground">{m.label}</span>
                  {done ? (
                    <span className="flex items-center gap-0.5 font-semibold text-primary">
                      <Check aria-hidden className="size-3.5" />
                      달성
                    </span>
                  ) : (
                    <span className="tabular-nums">
                      <span className="font-semibold">{m.value.toLocaleString()}</span>
                      <span className="text-muted-foreground">
                        {" "}
                        / {m.goal.toLocaleString()}
                        {m.unit}
                      </span>
                    </span>
                  )}
                </div>
                <Progress
                  value={m.goal === 0 ? 100 : Math.min(100, (m.value / m.goal) * 100)}
                  className="h-1.5"
                  aria-label={`${m.label} 진행률`}
                />
              </div>
            );
          })}
        </div>
      ) : (
        <p className="rounded-poster bg-muted/50 p-4 text-sm">
          {info.id === "official" ? "오리지널 제작자로 활동 중이에요." : "최고 등급에 도달했어요. 멋진 활동 고마워요!"}
        </p>
      )}
      <a href="#grades" className="-my-2 flex min-h-11 items-center justify-center text-sub font-semibold text-muted-foreground hover:text-foreground">
        등급별 조건과 혜택 <ChevronRight aria-hidden className="size-3.5" />
      </a>
    </section>
  );
}

const STATUS_STYLE: Record<string, string> = {
  active: "bg-emerald-500/10 text-emerald-400",
  resting: "bg-muted text-muted-foreground",
  revoked: "bg-destructive/10 text-destructive",
};

/** 베타 제작자(코드 이름 founding) 상태와 유지 조건 (lib/founding.ts). 대상이 아니면 그리지 않는다 */
async function FoundingCard({ userId }: { userId: string }) {
  const info = await getFoundingInfo(userId);
  if (!info) return null;
  const closedBeta = info.cohort === CLOSED_BETA_COHORT;
  const bonus = hasFoundingRateBonus(info.status, info.cohort);
  return (
    <section className={cn("flex flex-col gap-2 rounded-card p-4 sm:p-5", CARD)}>
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="flex items-center gap-1.5 text-title">
          <Gem aria-hidden className="size-4 text-primary" />
          {FOUNDING_NAME}
          {info.cohort ? ` ${info.cohort}기` : ""}
        </h2>
        <span className={cn("rounded-full px-2 py-0.5 text-xs font-semibold", STATUS_STYLE[info.status] ?? STATUS_STYLE.resting)}>
          {FOUNDING_LABEL[info.status]}
        </span>
      </div>
      {info.status === "revoked" ? (
        <p className="text-sub text-muted-foreground">운영 정책 위반으로 {FOUNDING_NAME} 혜택이 끝났어요.</p>
      ) : (
        <>
          <p className="text-body">
            {bonus
              ? `일반·아른 온리 작품 모두 배분율 ${percent(FOUNDING_BONUS_RATE)}p 가산, ${FOUNDING_NAME} 배지를 서비스 운영 기간 동안 받아요.`
              : "혜택이 잠시 멈춰 있어요. 공개 캐릭터를 업데이트하거나 신작을 공개하면 다음 달 1일에 자동으로 다시 시작해요."}
          </p>
          {closedBeta ? (
            <p className="text-sub text-muted-foreground">
              클로즈베타 제작자는 유지 조건이 없어요. 작품 업데이트를 쉬어도 기존 작품과 앞으로 공개할 작품 모두 계속 받아요.
            </p>
          ) : (
            <p className="text-sub text-muted-foreground">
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

/** 팬 유입 링크: 내 초대 링크로 가입한 사람이 결제하면 첫 결제부터 6개월 동안 결제액의 5%를 플로린으로 받는다 (lib/referrals.ts) */
async function FanLinkCard({ userId }: { userId: string }) {
  const [code, stats] = await Promise.all([ensureReferralCode(userId), getFanStats(userId)]);
  const cells = [
    { label: "가입", value: `${stats.joined.toLocaleString()}명` },
    { label: "보상 기간 중", value: `${stats.active.toLocaleString()}명` },
    { label: "이번 달 팬 유입", value: `${stats.monthStars.toLocaleString()}${STAR_NAME}` },
  ];
  return (
    <Section
      title="팬 유입 링크"
      description={`이 링크로 가입한 팬이 결제하면 첫 결제부터 ${FAN_REWARD_MONTHS}개월 동안 결제액의 ${Math.round(FAN_REWARD_RATE * 100)}%를 ${STAR_NAME}으로 드려요(제작자 등급이 있을 때). 친구 초대 보상도 함께 받아요.`}
      action={<ShareButton path={`/invite/${code}`} title="아른 초대" text="내 캐릭터를 만나러 와 주세요" />}
    >
      <dl className="grid grid-cols-3 divide-x divide-border/60 border-y border-border/60 py-3">
        {cells.map((c) => (
          <div key={c.label} className="flex flex-col-reverse items-center gap-0.5 px-1 text-center">
            <dt className="text-xs text-muted-foreground">{c.label}</dt>
            <dd className="text-base font-bold tabular-nums">{c.value}</dd>
          </div>
        ))}
      </dl>
    </Section>
  );
}

type IpTrackItem = Awaited<ReturnType<typeof listIpTrackProgress>>[number];

const ipGoals = [
  { key: "likes", label: "누적 좋아요", goal: IP_TRACK_GOALS.likes, unit: "" },
  { key: "monthPaidSpent", label: `이번 달 유료 ${POINT_NAME}`, goal: IP_TRACK_GOALS.paidSpent, unit: "" },
  { key: "monthChatUsers", label: "이번 달 대화한 사람", goal: IP_TRACK_GOALS.chatUsers, unit: "명" },
] as const;

/** 세 조건을 얼마나 채웠는지(0~3). 다 채운 조건은 1로 센다 */
const ipProgress = (c: IpTrackItem) => ipGoals.reduce((sum, g) => sum + Math.min(1, c[g.key] / g.goal), 0);

/**
 * ICONS IP 사업화 트랙 진행도: 이번 달 기준, 3개월 연속 모두 채우면 분기 선정 대상 (정책안 v2.8 3.3).
 * 세 조건에 가장 가까운 작품 하나만 펼치고 나머지는 접는다.
 */
async function IpTrackCard({ userId }: { userId: string }) {
  const items = (await listIpTrackProgress(userId)).sort((a, b) => ipProgress(b) - ipProgress(a)).slice(0, 10);
  if (!items.length) return null;
  const [lead, ...rest] = items;
  return (
    <Section
      title="IP 사업화 트랙 진행도"
      description="세 조건을 3개월 연속 모두 채우고 최근 6개월 제재가 없는 창작 캐릭터(2차 창작·실존 인물 제외)는 분기마다 굿즈 사업화를 검토해요. 저작권은 제작자에게 있어요."
    >
      <div className="@container border-t border-border/60">
        <IpTrackRow c={lead} />
        {rest.length > 0 && (
          <details className="group border-t border-border/60">
            <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 pt-2 text-sub font-semibold text-muted-foreground hover:text-foreground [&::-webkit-details-marker]:hidden">
              다른 작품 {rest.length}개
              <ChevronDown aria-hidden className="size-4 transition-transform group-open:rotate-180" />
            </summary>
            <ul className="flex flex-col divide-y divide-border/60">
              {rest.map((c) => <li key={c.id}><IpTrackRow c={c} /></li>)}
            </ul>
          </details>
        )}
      </div>
    </Section>
  );
}

function IpTrackRow({ c }: { c: IpTrackItem }) {
  return (
    <div className="flex flex-col gap-1.5 py-2">
      <Link href={`/character/${c.id}`} className="flex min-h-11 w-fit max-w-full items-center text-body font-bold hover:text-primary">
        <span className="truncate">{c.name}</span>
      </Link>
      <div className="grid gap-2.5 @[30rem]:grid-cols-3 @[30rem]:gap-4">
        {ipGoals.map((g) => {
          const value = c[g.key];
          return (
            <div key={g.key} className="flex flex-col gap-1">
              <div className="flex justify-between gap-2 text-label text-muted-foreground tabular-nums">
                <span>{g.label}</span>
                <span>
                  <span className="font-semibold text-foreground">{compactNumber(value)}</span> / {compactNumber(g.goal)}
                  {g.unit}
                </span>
              </div>
              <Progress value={Math.min(100, (value / g.goal) * 100)} className="h-1.5" aria-label={`${c.name} ${g.label} 진행률`} />
            </div>
          );
        })}
      </div>
    </div>
  );
}

type Grade = (typeof CREATOR_GRADES)[number];

/**
 * 등급별 조건과 배분율. 카드 폭이 넉넉하면 표로, 좁으면(휴대폰) 등급마다 같은 항목을 적은 카드로 보여 준다.
 * 로그인했으면 지금 내 등급 줄을 옅게 칠한다.
 */
function GradeTable({ current }: { current: string | null }) {
  const grades = CREATOR_GRADES.filter((g) => g.id !== "none");
  const condition = (g: Grade) =>
    g.id === "official" ? "운영팀 지정" : `공개 캐릭터 ${g.characters.toLocaleString()}개 · 유료 대화 ${compactNumber(g.paidChats)}회 · 팔로워 ${compactNumber(g.followers)}명`;
  const groups = (g: Grade) => [
    { label: "일반 작품", base: g.rate, tone: "" },
    { label: "아른 온리 작품", base: g.rate + EXCLUSIVE_BONUS_RATE, tone: "text-primary" },
  ];
  return (
    <Section
      id="grades"
      title="등급별 조건과 혜택"
      description={`세 가지 조건을 모두 채우면 다음 등급으로 올라가요. 배분율은 다른 사용자가 내 캐릭터와 대화하며 쓴 충전 ${POINT_NAME}에 적용돼요. 적립한 ${STAR_NAME}은 ${POINT_NAME}으로 1:1 교환하거나, 1${STAR_NAME} = ${STAR_WON}원으로 현금 정산할 수 있어요.`}
    >
      <div className="@container">
        <table className="hidden w-full text-[13px] @[34rem]:table">
          <thead>
            <tr className="text-left text-xs text-muted-foreground">
              <th rowSpan={2} className="border-b border-border/60 py-2 pr-2 align-bottom font-medium">
                등급
              </th>
              <th rowSpan={2} className="border-b border-border/60 py-2 pr-2 align-bottom font-medium">
                공개 캐릭터
              </th>
              <th rowSpan={2} className="border-b border-border/60 py-2 pr-2 align-bottom font-medium">
                유료 대화
              </th>
              <th rowSpan={2} className="border-b border-border/60 py-2 pr-2 align-bottom font-medium">
                팔로워
              </th>
              <th colSpan={2} className="pt-2 pr-2 font-medium">
                일반 작품
              </th>
              <th colSpan={2} className="pt-2 font-medium text-primary">
                아른 온리 작품
              </th>
            </tr>
            <tr className="border-b border-border/60 text-left text-xs text-muted-foreground">
              <th className="pb-2 pr-2 font-normal">기본</th>
              <th className="pb-2 pr-2 font-normal text-muted-foreground">{FOUNDING_NAME}</th>
              <th className="pb-2 pr-2 font-normal">기본</th>
              <th className="pb-2 font-normal text-muted-foreground">{FOUNDING_NAME}</th>
            </tr>
          </thead>
          <tbody>
            {grades.map((g) => (
              <tr
                key={g.id}
                aria-current={g.id === current ? "true" : undefined}
                className={cn("border-b border-border/60 last:border-0", g.id === current && "bg-primary/[0.05]")}
              >
                <td className="py-2.5 pr-2 pl-1">
                  <GradeBadge grade={{ id: g.id, label: g.label }} />
                </td>
                {g.id === "official" ? (
                  <td colSpan={3} className="py-2.5 pr-2 text-xs text-muted-foreground">
                    운영팀 지정
                  </td>
                ) : (
                  <>
                    <td className="py-2.5 pr-2 tabular-nums">{g.characters.toLocaleString()}개</td>
                    <td className="py-2.5 pr-2 tabular-nums">{compactNumber(g.paidChats)}회</td>
                    <td className="py-2.5 pr-2 tabular-nums">{compactNumber(g.followers)}명</td>
                  </>
                )}
                <td className="py-2.5 pr-2 font-bold tabular-nums">{percent(g.rate)}</td>
                <td className="py-2.5 pr-2 tabular-nums text-muted-foreground">{percent(g.rate + FOUNDING_BONUS_RATE)}</td>
                <td className="py-2.5 pr-2 font-bold tabular-nums text-primary">{percent(g.rate + EXCLUSIVE_BONUS_RATE)}</td>
                <td className="py-2.5 tabular-nums text-muted-foreground">{percent(g.rate + EXCLUSIVE_BONUS_RATE + FOUNDING_BONUS_RATE)}</td>
              </tr>
            ))}
          </tbody>
        </table>

        <ul className="flex flex-col gap-2 @[34rem]:hidden">
          {grades.map((g) => (
            <li
              key={g.id}
              aria-current={g.id === current ? "true" : undefined}
              className={cn(
                "flex flex-col gap-2.5 rounded-poster border border-border/60 p-3",
                g.id === current && "border-primary/40 bg-primary/[0.04]",
              )}
            >
              <div className="flex flex-col gap-1">
                <GradeBadge grade={{ id: g.id, label: g.label }} className="w-fit" />
                <p className="text-xs text-muted-foreground tabular-nums">{condition(g)}</p>
              </div>
              <dl className="grid grid-cols-2 gap-2">
                {groups(g).map((x) => (
                  <div key={x.label} className="flex flex-col gap-0.5 rounded-lg bg-muted/40 px-3 py-2">
                    <dt className={cn("text-xs text-muted-foreground", x.tone)}>{x.label}</dt>
                    <dd className="flex flex-wrap items-baseline gap-x-1.5 tabular-nums">
                      <span className={cn("text-base font-bold", x.tone)}>{percent(x.base)}</span>
                      <span className="text-xs text-muted-foreground">
                        {FOUNDING_NAME} {percent(x.base + FOUNDING_BONUS_RATE)}
                      </span>
                    </dd>
                  </div>
                ))}
              </dl>
            </li>
          ))}
        </ul>
      </div>
      <ul className="mt-4 flex flex-col gap-1 border-t border-border/60 pt-4 text-xs leading-relaxed text-muted-foreground">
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
    </Section>
  );
}

async function OfficialTab() {
  const viewer = await getCurrentUser();
  const creators = await listOfficialCreators(viewer);
  if (!creators.length) return <EmptyState title="아직 오리지널 제작자가 없어요." />;
  const official = gradeView("official");
  return (
    <div className="flex flex-col gap-4">
      <p className="flex items-start gap-2 text-sub text-muted-foreground">
        <BadgeCheck aria-hidden className="mt-0.5 size-4 shrink-0" />
        아른과 함께하는 오리지널 제작자예요. 정산 우대와 전담 지원을 받으며 꾸준히 작품을 선보여요.
      </p>
      <ul className="flex flex-col gap-4">
        {creators.map((c) => (
          <li key={c.id} className={cn("flex flex-col gap-4 rounded-card p-4 sm:p-5", CARD)}>
            <Link href={`/creator/${c.id}`} className="group flex min-w-0 items-center gap-3">
              <AvatarImg src={c.image} name={c.name} className="size-11" />
              <div className="flex min-w-0 flex-col gap-0.5">
                <p className="flex min-w-0 items-center gap-1.5">
                  <span className="truncate text-base font-bold group-hover:text-primary">{c.name}</span>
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
              <div className="grid grid-cols-2 gap-x-3 gap-y-5 sm:grid-cols-3 lg:gap-x-4">
                {c.characters.map((ch) => (
                  <CoverCard key={ch.id} c={ch} />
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
    <div className="flex flex-col gap-6">
      <Section title="아른 온리란?">
        <p className="max-w-read text-sub text-muted-foreground">
          아른에서만 만날 수 있는 단독 공개 작품이에요. 제작자는 배분율을 {percent(EXCLUSIVE_BONUS_RATE)}p(공개 후 {EXCLUSIVE_NEW_DAYS}일은{" "}
          {percent(EXCLUSIVE_BONUS_RATE + EXCLUSIVE_NEW_BONUS_RATE)}p) 더 받고, 단독 공개를 켠 뒤{" "}
          {EXCLUSIVE_LOCK_DAYS}일 동안은 해제할 수 없어요. 캐릭터 편집의 공개 설정에서 켤 수 있어요.
        </p>
      </Section>
      {list.length === 0 ? <EmptyState title="아직 아른 온리 작품이 없어요." /> : <CoverGrid items={list} />}
    </div>
  );
}

function ClubSkeleton() {
  return (
    <>
      <Skeleton className="h-10 w-72" />
      <div className={GRID}>
        <Skeleton className={cn("h-72 rounded-card", ASIDE)} />
        <div className={MAIN}>
          <Skeleton className="h-36 rounded-card" />
          <Skeleton className="h-80 rounded-card" />
        </div>
      </div>
    </>
  );
}
