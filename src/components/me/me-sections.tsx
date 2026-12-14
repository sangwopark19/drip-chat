import type { ReactNode } from "react";
import Link from "next/link";
import { ArrowUpRight, ChevronRight, Coins, Crown, Gift, Plus, Settings2, Sparkles, Star, TrendingUp, UserRound, type LucideIcon } from "lucide-react";
import { AvatarImg } from "@/components/common/avatar-img";
import { HScroll } from "@/components/common/h-scroll";
import { SectionHead } from "@/components/home/home-sections";
import { Badge } from "@/components/ui/badge";
import { POINT_NAME, STAR_NAME } from "@/lib/config";
import type { CharacterCardData } from "@/lib/queries/characters";
import { cn } from "@/lib/utils";

/*
 * 마이페이지(app/(main)/me/page.tsx) 조각. 홈과 같은 결로 흰 카드·얇은 테두리·옅은 그림자를 쓰고,
 * 강조색은 크라운 '충전' 하나에만 쓴다. 캐릭터 이름은 명조(font-serif, 페이지 바깥에서 homeSerif.variable).
 */

/** 흰 카드 바탕 (홈 home-sections.tsx CARD와 같은 값) */
const CARD = "border border-border/60 bg-card shadow-[0_2px_12px_rgb(0_0_0/0.04)]";

// ── 프로필 ──────────────────────────────────────────────────────────────

export function ProfileCard({
  me,
  badge,
  gradeLabel,
}: {
  me: { id: string; name: string; email: string; image: string | null; bio: string };
  badge: { emoji: string; name: string } | null;
  /** 제작자 등급 이름 (등급이 없으면 null) */
  gradeLabel: string | null;
}) {
  const button =
    "flex h-9 items-center justify-center gap-1.5 rounded-full border border-border/70 bg-card px-3.5 text-[13px] font-medium transition hover:bg-accent";
  return (
    <section className={cn("flex flex-col gap-4 rounded-3xl p-5 sm:flex-row sm:items-center sm:gap-5 lg:p-6", CARD)}>
      <div className="flex min-w-0 flex-1 items-center gap-4">
        <AvatarImg src={me.image} name={me.name} className="size-16 text-xl lg:size-[72px]" />
        <div className="flex min-w-0 flex-1 flex-col gap-0.5">
          <p className="flex min-w-0 flex-wrap items-center gap-1.5">
            <span className="truncate text-lg font-bold lg:text-xl">{me.name}</span>
            {badge && (
              <span title={badge.name} className="text-base">
                {badge.emoji}
              </span>
            )}
            {gradeLabel && <Badge variant="secondary">{gradeLabel} 제작자</Badge>}
          </p>
          <p className="truncate text-[13px] text-muted-foreground">{me.email}</p>
          {me.bio && <p className="line-clamp-2 text-sm text-foreground/80">{me.bio}</p>}
        </div>
      </div>
      <div className="grid grid-cols-2 gap-2 sm:flex sm:shrink-0">
        <Link href={`/creator/${me.id}`} className={button}>
          <UserRound aria-hidden className="size-4" />내 프로필
        </Link>
        <Link href="/settings" className={button}>
          <Settings2 aria-hidden className="size-4" />
          설정
        </Link>
      </div>
    </section>
  );
}

// ── 지갑: 크라운·플로린·아른 클럽 ───────────────────────────────────────

export function WalletRow({
  points,
  wallet,
  stars,
  showStars,
  tierLabel,
}: {
  points: number;
  wallet: { paid: number; bonus: number; dev: number; expiringSoon: number };
  stars: number;
  /** 제작자 묶음을 보일 때만 플로린 카드를 보인다 (lib/me-menu.ts showsCreatorTools) */
  showStars: boolean;
  tierLabel: string;
}) {
  return (
    <section className={cn("grid gap-3 lg:gap-4", showStars ? "grid-cols-2 lg:grid-cols-[1.4fr_1fr_1fr]" : "lg:grid-cols-[2fr_1fr]")}>
      <Link
        href="/store"
        aria-label={`보유 ${POINT_NAME} ${points.toLocaleString()}, ${POINT_NAME} 충전`}
        className={cn("group col-span-full flex flex-col gap-1 rounded-3xl p-5 transition hover:shadow-md lg:col-span-1 lg:p-6", CARD)}
      >
        <span className="flex items-center justify-between gap-2">
          <span className="flex items-center gap-1.5 text-[13px] font-medium text-muted-foreground">
            <Coins aria-hidden className="size-4 text-primary" />
            보유 {POINT_NAME}
          </span>
          <span className="bg-brand flex h-8 items-center rounded-full px-3.5 text-[13px] font-semibold text-white shadow-sm shadow-primary/20 transition group-hover:brightness-110">
            충전
          </span>
        </span>
        <span className="text-[28px] font-extrabold leading-tight tracking-tight tabular-nums lg:text-[32px]">{points.toLocaleString()}</span>
        <span className="text-xs text-muted-foreground tabular-nums">
          충전 {wallet.paid.toLocaleString()} · 보너스 {wallet.bonus.toLocaleString()}
          {wallet.dev > 0 && ` · 개발용 ${wallet.dev.toLocaleString()}`}
          {wallet.expiringSoon > 0 && (
            <span className="text-rose-600 dark:text-rose-400"> · 7일 내 만료 {wallet.expiringSoon.toLocaleString()}</span>
          )}
        </span>
      </Link>

      {showStars && (
        <Link href="/me/earnings" className={cn("flex flex-col gap-1 rounded-3xl p-4 transition hover:shadow-md lg:p-6", CARD)}>
          <span className="flex items-center gap-1.5 text-[13px] font-medium text-muted-foreground">
            <Star aria-hidden className="size-4 fill-amber-400 text-amber-400" />
            제작자 수익
          </span>
          <span className="text-2xl font-extrabold leading-tight tracking-tight tabular-nums lg:text-[28px]">
            {stars.toLocaleString()}
            <span className="ml-1 text-sm font-medium text-muted-foreground">{STAR_NAME}</span>
          </span>
          <span className="text-xs text-muted-foreground">플로린샵 교환·정산 신청</span>
        </Link>
      )}

      {/* 결제 등급은 본인에게만 보인다 (정책안 v2.8 원칙) */}
      <Link
        href="/me/club"
        className={cn(
          "flex justify-between gap-2 rounded-3xl border border-amber-500/25 bg-amber-500/[0.07] p-4 transition hover:border-amber-500/50 lg:flex-col lg:p-6",
          showStars ? "flex-col" : "col-span-full items-center lg:col-span-1 lg:items-stretch",
        )}
      >
        <span className="flex flex-col gap-1">
          <span className="flex items-center gap-1.5 text-[13px] font-medium text-amber-700 dark:text-amber-400">
            <Crown aria-hidden className="size-4" />
            아른 클럽
          </span>
          <span className="text-lg font-bold leading-tight lg:text-xl">{tierLabel}</span>
        </span>
        <span className="flex items-center text-xs text-muted-foreground">
          혜택 보기 <ChevronRight aria-hidden className="size-3.5" />
        </span>
      </Link>
    </section>
  );
}

// ── 제작 활동 (제작자만) ────────────────────────────────────────────────

export function CreatorTools({ characters, gradeLabel, donationsHref }: { characters: number; gradeLabel: string | null; donationsHref: string }) {
  const tile =
    "flex min-w-0 flex-col items-center justify-center gap-1 rounded-2xl bg-muted/50 px-1 py-3.5 text-center transition hover:bg-muted lg:py-5";
  const icon = "size-5 text-muted-foreground lg:size-6";
  const label = "truncate text-xs font-medium lg:text-[13px]";
  return (
    <section className={cn("flex flex-col gap-3 rounded-3xl p-4 lg:gap-4 lg:p-6", CARD)}>
      <h2 className="flex items-center gap-1.5 px-1 text-base font-bold tracking-tight lg:text-lg">
        <Sparkles aria-hidden className="size-4 text-primary" />
        제작 활동
      </h2>
      <div className="grid grid-cols-4 gap-2 lg:gap-3">
        <Link href="/my/characters" className={tile}>
          <span className="text-lg font-extrabold leading-5 tabular-nums lg:text-2xl lg:leading-6">
            {characters.toLocaleString()}
            <span className="ml-0.5 text-xs font-medium text-muted-foreground lg:text-sm">개</span>
          </span>
          <span className={label}>내 캐릭터</span>
        </Link>
        <Link href="/me/earnings" className={tile}>
          <TrendingUp aria-hidden className={icon} />
          <span className={label}>수익·정산</span>
        </Link>
        <Link href="/creator-club" className={tile}>
          <Crown aria-hidden className={icon} />
          <span className={label}>
            제작자 클럽
            {gradeLabel && <span className="sr-only"> (현재 {gradeLabel})</span>}
          </span>
        </Link>
        <Link href={donationsHref} className={tile}>
          <Gift aria-hidden className={icon} />
          <span className={label}>후원 내역</span>
        </Link>
      </div>
    </section>
  );
}

// ── 관심 캐릭터: 작은 표지 줄 ───────────────────────────────────────────

export function LikedCovers({ items }: { items: CharacterCardData[] }) {
  return (
    <section className="flex min-w-0 flex-col gap-3 lg:gap-4">
      <SectionHead title="관심 캐릭터" href="/likes" />
      <HScroll className="scroll-px-4 sm:scroll-px-6 lg:mx-0 lg:scroll-px-0 lg:px-0">
        {items.map((c) => (
          <Link
            key={c.id}
            href={`/character/${c.id}`}
            prefetch={false}
            className="group flex w-[84px] shrink-0 snap-start flex-col gap-1.5 lg:w-[96px]"
          >
            <span className="block aspect-[3/4] overflow-hidden rounded-xl border border-black/5 bg-muted shadow-sm transition group-hover:shadow-md">
              {c.imageUrl && (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={c.imageUrl} alt="" loading="lazy" className="size-full object-cover object-top" />
              )}
            </span>
            <span className="truncate text-center font-serif text-xs font-bold transition group-hover:text-primary lg:text-[13px]">{c.name}</span>
          </Link>
        ))}
      </HScroll>
    </section>
  );
}

// ── 페르소나: 칩 ────────────────────────────────────────────────────────

export function PersonaChips({ personas }: { personas: { id: string; name: string; isDefault: boolean }[] }) {
  const chip = "flex h-9 max-w-full items-center gap-1.5 rounded-full border px-3.5 text-sm transition";
  return (
    <section className="flex min-w-0 flex-col gap-3 lg:gap-4">
      <SectionHead title="페르소나" href="/me/personas" linkLabel="관리" />
      <div className="flex flex-wrap gap-2">
        {personas.map((p) => (
          <Link
            key={p.id}
            href="/me/personas"
            className={cn(
              chip,
              p.isDefault ? "border-primary/35 bg-primary/[0.06] font-semibold" : "border-border/70 bg-card hover:bg-accent",
            )}
          >
            <span className="truncate">{p.name}</span>
            {p.isDefault && <span className="shrink-0 rounded bg-primary px-1 text-[10px] font-bold leading-4 text-primary-foreground">기본</span>}
          </Link>
        ))}
        <Link
          href="/me/personas"
          aria-label="페르소나 추가"
          className={cn(chip, "border-dashed border-border text-muted-foreground hover:bg-accent hover:text-foreground")}
        >
          <Plus aria-hidden className="size-4" />
        </Link>
      </div>
    </section>
  );
}

// ── 메뉴: 상자 없는 줄 목록 ─────────────────────────────────────────────

export type MeLink = {
  href: string;
  label: string;
  icon: LucideIcon;
  /** 사이트 밖(디스코드·메일). 메일이 아니면 새 탭으로 연다 */
  external?: boolean;
  /** 오른쪽 끝에 붙이는 값 (대표 배지·고객센터 메일 주소) */
  value?: ReactNode;
};

export function MenuGroup({ title, links }: { title: string; links: MeLink[] }) {
  return (
    <section className="flex min-w-0 flex-col" aria-label={title}>
      <h2 className="px-1 pb-1 text-xs font-semibold text-muted-foreground">{title}</h2>
      <ul className="flex flex-col">
        {links.map((l) => (
          <li key={l.href} className="border-b border-border/50 last:border-b-0">
            <MenuRow {...l} />
          </li>
        ))}
      </ul>
    </section>
  );
}

function MenuRow({ href, label, icon: Icon, external, value }: MeLink) {
  const className =
    "group flex h-12 items-center gap-3 rounded-lg px-1 outline-none transition-colors hover:bg-foreground/[0.03] focus-visible:ring-2 focus-visible:ring-ring";
  const body = (
    <>
      <Icon aria-hidden className="size-[18px] shrink-0 text-muted-foreground" />
      <span className="min-w-0 flex-1 truncate text-[15px]">{label}</span>
      {value && <span className="min-w-0 max-w-[50%] truncate text-xs text-muted-foreground">{value}</span>}
      {external ? (
        <ArrowUpRight aria-hidden className="size-4 shrink-0 text-muted-foreground" />
      ) : (
        <ChevronRight aria-hidden className="size-4 shrink-0 text-muted-foreground/70 transition group-hover:translate-x-0.5 group-hover:text-foreground" />
      )}
    </>
  );
  if (external) {
    const web = href.startsWith("http");
    return (
      <a href={href} className={className} target={web ? "_blank" : undefined} rel={web ? "noopener noreferrer" : undefined}>
        {body}
      </a>
    );
  }
  return (
    <Link href={href} className={className}>
      {body}
    </Link>
  );
}
