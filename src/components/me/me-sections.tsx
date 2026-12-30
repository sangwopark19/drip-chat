import type { ReactNode } from "react";
import { ProgressLink as Link } from "@/components/layout/intent-link";
import { ArrowUpRight, ChevronRight, Coins, Settings2, type LucideIcon } from "lucide-react";
import { AvatarImg } from "@/components/common/avatar-img";
import { CheckinButton } from "@/components/store/checkin-button";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { POINT_NAME } from "@/lib/config";

/** 얼굴·닉네임과 설정으로 가는 문 하나 */
export function ProfileLine({ me, badge, gradeLabel }: {
  me: { name: string; image: string | null };
  badge: { emoji: string; name: string } | null;
  /** 제작자 등급 이름 (등급이 없으면 null) */
  gradeLabel: string | null;
}) {
  return (
    <section aria-label="내 프로필" className="flex min-w-0 items-center gap-3">
      <AvatarImg src={me.image} name={me.name} className="size-14 text-lg" />
      <p className="flex min-w-0 flex-1 flex-wrap items-center gap-x-1.5 gap-y-0.5">
        <span className="max-w-full truncate text-title font-bold">{me.name}</span>
        {badge && <span title={badge.name}>{badge.emoji}</span>}
        {gradeLabel && <Badge variant="secondary">{gradeLabel} 제작자</Badge>}
      </p>
      <Button asChild variant="outline" size="lg" className="px-4"><Link href="/settings"><Settings2 aria-hidden />설정</Link></Button>
    </section>
  );
}

/** 보유 크라운과 오늘 받을 출석. 충전으로 가는 문은 머리줄의 크라운 하나만 둔다 */
export function CrownCard({ points, expiringSoon, reward }: { points: number; expiringSoon: number; reward: number | null }) {
  return (
    <section aria-label={POINT_NAME} className="flex min-w-0 flex-wrap items-center justify-between gap-x-4 gap-y-2 rounded-card border bg-card px-4 py-3">
      <Link href="/store?tab=history" aria-label={`보유 ${POINT_NAME} ${points.toLocaleString()}, 내역 보기`} className="group flex min-h-11 min-w-0 flex-col justify-center rounded-lg">
        <span className="flex items-center gap-1 text-sub text-muted-foreground group-hover:text-foreground">
          <Coins aria-hidden className="size-4 text-primary" />{POINT_NAME}<ChevronRight aria-hidden className="size-3.5" />
        </span>
        <span className="text-page leading-tight font-bold tabular-nums">{points.toLocaleString()}</span>
        {expiringSoon > 0 && <span className="text-label text-muted-foreground">7일 안에 {expiringSoon.toLocaleString()} 만료</span>}
      </Link>
      {/* 받은 뒤에도 같은 자리에 결과가 남도록 늘 그린다 */}
      <CheckinButton primary reward={reward} track="me_checkin" className="grow sm:grow-0" />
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
  /** 오른쪽 끝에 붙이는 값 (대표 배지·등급·고객센터 메일 주소) */
  value?: ReactNode;
};

/** children은 링크가 아닌 줄(<li>). 목록 맨 아래에 붙는다 */
export function MenuGroup({ title, links, children }: { title: string; links: MeLink[]; children?: ReactNode }) {
  return (
    <section className="flex min-w-0 flex-col" aria-label={title}>
      <h2 className="pb-1 text-title font-bold">{title}</h2>
      <ul className="flex flex-col">
        {links.map((l) => (
          <li key={l.href} className="border-b border-border/50 last:border-b-0">
            <MenuRow {...l} />
          </li>
        ))}
        {children}
      </ul>
    </section>
  );
}

function MenuRow({ href, label, icon: Icon, external, value }: MeLink) {
  const className = "group flex min-h-12 items-center gap-3 rounded-lg transition-colors hover:bg-foreground/[0.03] focus-visible:-outline-offset-2";
  const End = external ? ArrowUpRight : ChevronRight;
  const body = (
    <>
      <Icon aria-hidden className="size-[18px] shrink-0 text-muted-foreground" />
      <span className="min-w-0 flex-1 truncate text-body">{label}</span>
      {value && <span className="max-w-[50%] min-w-0 text-sub [overflow-wrap:anywhere] text-muted-foreground">{value}</span>}
      <End aria-hidden className="size-4 shrink-0 text-subtle group-hover:text-foreground" />
    </>
  );
  if (!external) return <Link href={href} className={className}>{body}</Link>;
  const web = href.startsWith("http");
  return (
    <a href={href} className={className} target={web ? "_blank" : undefined} rel={web ? "noopener noreferrer" : undefined}>
      {body}
    </a>
  );
}
