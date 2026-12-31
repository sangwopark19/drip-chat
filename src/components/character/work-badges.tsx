import Link from "next/link";
import { PAIRING_BADGE_HREF, pairingBadges } from "@/lib/pairing";
import { cn } from "@/lib/utils";

type Badge = { label: string; href?: string; tone?: keyof typeof TONE };

export type BadgeWork = {
  pairing: string;
  category?: { id?: string; name: string } | null;
  isAdult: boolean;
  isOfficial: boolean;
  isExclusive: boolean;
  nonCommercial?: boolean;
  game?: boolean;
};

const TONE = {
  pairing: "bg-primary text-primary-foreground",
  adult: "bg-red-600 text-white",
  exclusive: "bg-violet-600 text-white",
  plain: "bg-foreground/[0.14] text-foreground",
};

/** 작품 이름 위의 작은 표시. 관계 장르만 대표색으로 채운다. links를 끄면 글자만 둔다. extra는 제작자만 보는 상태(임시 저장·비공개)다 */
export function WorkBadges({ work, links = true, extra = [] }: { work: BadgeWork; links?: boolean; extra?: string[] }) {
  const { category } = work;
  const pairings: string[] = pairingBadges(work.pairing);
  const badges: Badge[] = pairings.map(label => ({ label, tone: "pairing", href: PAIRING_BADGE_HREF[label as keyof typeof PAIRING_BADGE_HREF] }));
  // 카테고리 이름이 관계 장르와 같으면(예: 카테고리 'BL') 한 번만 보인다.
  if (category && !pairings.includes(category.name)) badges.push({ label: category.name, href: category.id ? `/category/${category.id}` : undefined });
  badges.push(work.isAdult ? { label: "19", tone: "adult" } : { label: "전체 이용가" });
  if (work.isOfficial) badges.push({ label: "공식" });
  if (work.isExclusive) badges.push({ label: "아른 온리", tone: "exclusive" });
  if (work.nonCommercial) badges.push({ label: "2차 창작" });
  if (work.game) badges.push({ label: "채팅 게임" });
  badges.push(...extra.map(label => ({ label })));
  return (
    <div className="flex min-w-0 flex-wrap items-center gap-1.5">
      {badges.map(({ label, href, tone = "plain" }, i) => {
        const className = cn("inline-flex min-h-6 min-w-6 items-center justify-center rounded-md px-2 text-label font-bold", TONE[tone]);
        // 보이는 크기는 그대로 두고 누름 자리만 44px로 넓힌다. 옆 표시 쪽으로는 겹치지 않게 간격의 절반까지만, 맨 앞은 빈 왼쪽으로 넓힌다.
        return links && href
          ? <Link key={label} href={href} className={cn(className, "relative after:absolute after:-inset-y-2.5 after:-right-[3px] hover:brightness-110", i ? "after:-left-[3px]" : "after:-left-3")}>{label}</Link>
          : <span key={label} className={className}>{label}</span>;
      })}
    </div>
  );
}
