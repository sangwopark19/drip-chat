import "server-only";
import { findBadge } from "@/lib/badges";
import { gradeInfo } from "@/lib/creator";
import { GradeBadge, UserBadge } from "./user-badge";

/** 서버 컴포넌트용: 배지 ID만으로 대표 배지를 그린다 */
export function RepresentativeBadge({
  badgeId,
  showName,
  className,
}: {
  badgeId: string | null | undefined;
  showName?: boolean;
  className?: string;
}) {
  const badge = findBadge(badgeId);
  if (!badge) return null;
  return (
    <UserBadge
      badge={{ id: badge.id, name: badge.name, emoji: badge.emoji, description: badge.description }}
      showName={showName}
      className={className}
    />
  );
}

/** 서버 컴포넌트용: 등급 ID만으로 등급 배지를 그린다 */
export function CreatorGradeBadge({ gradeId, className }: { gradeId: string | null | undefined; className?: string }) {
  if (!gradeId) return null;
  const grade = gradeInfo(gradeId);
  return <GradeBadge grade={{ id: grade.id, label: grade.label }} className={className} />;
}
