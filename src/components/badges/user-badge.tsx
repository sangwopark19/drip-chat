import { cn } from "@/lib/utils";

/**
 * 닉네임 옆에 붙이는 배지들. 서버·클라이언트 컴포넌트 어디서나 쓸 수 있다.
 * 배지 정의(lib/badges.ts)는 DB 모듈을 함께 불러오므로, 서버에서 `badgeView(id)`
 * (lib/queries/social.ts)로 풀어 넘긴다. 서버 컴포넌트라면 `<RepresentativeBadge badgeId />`를 써도 된다.
 */

export type BadgeView = { id: string; name: string; emoji: string; description: string };
export type GradeView = { id: string; label: string };

/** 대표 배지: 이모지 + (선택) 이름 */
export function UserBadge({
  badge,
  showName = false,
  className,
}: {
  badge: BadgeView | null | undefined;
  showName?: boolean;
  className?: string;
}) {
  if (!badge) return null;
  return (
    <span
      title={`${badge.name} · ${badge.description}`}
      aria-label={`대표 배지 ${badge.name}`}
      className={cn(
        "inline-flex shrink-0 items-center gap-1 rounded-full bg-muted/70 px-1.5 py-px text-[11px] font-medium leading-4 text-foreground/80",
        !showName && "px-1",
        className,
      )}
    >
      <span aria-hidden>{badge.emoji}</span>
      {showName && <span className="truncate">{badge.name}</span>}
    </span>
  );
}

const GRADE_STYLE: Record<string, string> = {
  sprout: "bg-emerald-500/15 text-emerald-300",
  rookie: "bg-sky-500/15 text-sky-300",
  rising: "bg-violet-500/15 text-violet-300",
  star: "bg-amber-500/15 text-amber-300",
  legend: "bg-rose-500/15 text-rose-300",
  official: "bg-brand text-white",
};

/** 크리에이터 등급 배지. 미획득(none)이면 그리지 않는다 */
export function GradeBadge({ grade, className }: { grade: GradeView | null | undefined; className?: string }) {
  if (!grade || grade.id === "none") return null;
  return (
    <span
      className={cn(
        "inline-flex shrink-0 items-center rounded-full px-2 py-px text-[11px] font-semibold leading-4",
        GRADE_STYLE[grade.id] ?? "bg-muted text-muted-foreground",
        className,
      )}
    >
      {grade.id === "official" ? "공식 크리에이터" : `${grade.label} 크리에이터`}
    </span>
  );
}
