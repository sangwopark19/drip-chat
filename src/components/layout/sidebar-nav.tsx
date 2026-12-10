"use client";

import { Suspense, type ReactNode } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Plus } from "lucide-react";
import { cn } from "@/lib/utils";
import { ACCOUNT_NAV, CREATE_HREF, isActivePath, NAV_GROUPS, NAV_HEADING, NAV_ROW, type NavGroup } from "./nav-items";

/** 메뉴 오른쪽에 붙일 표시 (예: 개발자 노트의 NEW). 서버 컴포넌트를 Suspense로 감싸 넘긴다. */
export type NavBadges = Partial<Record<string, ReactNode>>;

type NavProps = {
  onNavigate?: () => void;
  badges?: NavBadges;
  /** 크라운 충전·마이 묶음까지 넣는다 (햄버거 메뉴) */
  withAccount?: boolean;
};

/** usePathname()은 요청 시점 값이므로 Suspense 안에서 읽고, 프리렌더에는 활성 표시 없는 메뉴를 쓴다. */
export function SidebarNav(props: NavProps) {
  return (
    <Suspense fallback={<NavList pathname={null} {...props} />}>
      <ActiveNav {...props} />
    </Suspense>
  );
}

function ActiveNav(props: NavProps) {
  return <NavList pathname={usePathname()} {...props} />;
}

function NavList({ pathname, onNavigate, badges, withAccount }: NavProps & { pathname: string | null }) {
  const groups = withAccount ? [...NAV_GROUPS, ACCOUNT_NAV] : NAV_GROUPS;
  return (
    <nav aria-label="주 메뉴" className="flex flex-col">
      <Link
        href={CREATE_HREF}
        onClick={onNavigate}
        className="bg-brand mb-3 flex h-11 shrink-0 items-center justify-center gap-1.5 rounded-xl text-sm font-semibold text-white shadow-md shadow-primary/20 outline-none transition hover:brightness-110 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background"
      >
        <Plus className="size-4" aria-hidden /> 캐릭터 제작
      </Link>
      {groups.map((group, i) => (
        <NavGroupList key={group.title ?? i} group={group} pathname={pathname} onNavigate={onNavigate} badges={badges} />
      ))}
    </nav>
  );
}

/** 로그아웃 상태의 데스크톱 사이드바에 붙이는 크라운 충전·마이 묶음 (로그인 여부를 읽는 Suspense 안에서 쓴다) */
export function AccountNav() {
  return <NavGroupList group={ACCOUNT_NAV} pathname={usePathname()} />;
}

function NavGroupList({ group, pathname, onNavigate, badges }: NavProps & { group: NavGroup; pathname: string | null }) {
  return (
    <div role={group.title ? "group" : undefined} aria-label={group.title} className="flex flex-col gap-0.5">
      {group.title && (
        <p aria-hidden className={NAV_HEADING}>
          {group.title}
        </p>
      )}
      {group.items.map(({ href, label, icon: Icon }) => {
        const active = pathname !== null && isActivePath(pathname, href);
        return (
          <Link
            key={href}
            href={href}
            onClick={onNavigate}
            aria-current={active ? "page" : undefined}
            className={cn(
              NAV_ROW,
              "group/nav gap-3 text-sm font-medium text-foreground/75",
              active && "bg-primary/[0.08] font-semibold text-primary hover:bg-primary/[0.11] hover:text-primary",
            )}
          >
            <Icon
              aria-hidden
              className={cn("size-[18px] shrink-0 text-muted-foreground transition-colors group-hover/nav:text-foreground", active && "text-primary group-hover/nav:text-primary")}
            />
            {label}
            {badges?.[href]}
          </Link>
        );
      })}
    </div>
  );
}
