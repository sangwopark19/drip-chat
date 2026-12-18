import { Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { ChevronRight } from "lucide-react";
import { BadgeGrid } from "@/components/badges/badge-grid";
import { UserBadge } from "@/components/badges/user-badge";
import { AvatarImg } from "@/components/common/avatar-img";
import { Skeleton } from "@/components/ui/skeleton";
import { BADGES, checkBadges, type BadgeTrigger } from "@/lib/badges";
import { badgeView, listUserBadges } from "@/lib/queries/social";
import { requireUser } from "@/lib/session";

export const metadata: Metadata = { title: "활동 배지" };

/** 화면을 열 때 놓친 배지가 있는지 한 번 더 확인한다 (배지 도입 전 활동 포함) */
const BACKFILL_TRIGGERS: BadgeTrigger[] = ["signup", "chat", "character", "follow", "checkin", "donation", "like", "image", "persona"];

export default function BadgesPage() {
  return (
    <div className="mx-auto flex w-full max-w-4xl flex-col gap-5 px-[var(--catalog-gutter)] py-6 sm:py-8">
      <div className="flex flex-col gap-1">
        <h1 className="text-2xl font-bold tracking-tight lg:text-3xl">활동 배지</h1>
        <p className="text-sm text-muted-foreground">활동하며 모은 배지예요. 하나를 대표 배지로 고르면 닉네임 옆에 보여요.</p>
      </div>
      <Suspense fallback={<BadgesSkeleton />}>
        <BadgesContent />
      </Suspense>
    </div>
  );
}

async function BadgesContent() {
  const me = await requireUser("/badges");
  for (const trigger of BACKFILL_TRIGGERS) await checkBadges(me.id, trigger);
  const owned = await listUserBadges(me.id);
  const representative = me.representativeBadge && owned.has(me.representativeBadge) ? me.representativeBadge : null;

  const items = BADGES.map((b) => ({
    id: b.id,
    name: b.name,
    emoji: b.emoji,
    description: b.description,
    earnedAt: owned.get(b.id) ?? null,
  })).sort((a, b) => Number(Boolean(b.earnedAt)) - Number(Boolean(a.earnedAt)));

  return (
    <>
      <Link
        href={`/creator/${me.id}`}
        className="group flex items-center gap-3 rounded-2xl border border-border/70 bg-card p-4 transition-colors hover:border-primary/40"
      >
        <AvatarImg src={me.image} name={me.name} className="size-11" />
        <div className="flex min-w-0 flex-1 flex-col gap-0.5">
          <p className="flex min-w-0 items-center gap-1.5 font-semibold">
            <span className="truncate">{me.name}</span>
            <UserBadge badge={badgeView(representative)} showName />
          </p>
          <p className="text-xs text-muted-foreground">
            {owned.size} / {BADGES.length}개 획득 · 내 제작자 페이지에서 이렇게 보여요
          </p>
        </div>
        <ChevronRight className="size-4 text-muted-foreground transition group-hover:translate-x-0.5" />
      </Link>
      <BadgeGrid badges={items} representative={representative} />
    </>
  );
}

function BadgesSkeleton() {
  return (
    <>
      <Skeleton className="h-20 w-full rounded-2xl" />
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
        {Array.from({ length: 8 }, (_, i) => (
          <Skeleton key={i} className="h-44 rounded-2xl" />
        ))}
      </div>
    </>
  );
}
