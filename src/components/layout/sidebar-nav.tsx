"use client";

import { Suspense, type ReactNode } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Plus } from "lucide-react";
import { cn } from "@/lib/utils";
import { isActivePath, NAV_ITEMS, NAV_SECONDARY } from "./nav-items";

/** 메뉴 오른쪽에 붙일 표시 (예: 개발자 노트의 NEW). 서버 컴포넌트를 Suspense로 감싸 넘긴다. */
export type NavBadges = Partial<Record<string, ReactNode>>;

type NavProps = { onNavigate?: () => void; badges?: NavBadges };

/** usePathname()은 요청 시점 값이므로 Suspense 안에서 읽고, 프리렌더에는 활성 표시 없는 메뉴를 쓴다. */
export function SidebarNav({ onNavigate, badges }: NavProps) {
  return (
    <Suspense fallback={<NavList pathname={null} onNavigate={onNavigate} badges={badges} />}>
      <ActiveNav onNavigate={onNavigate} badges={badges} />
    </Suspense>
  );
}

function ActiveNav(props: NavProps) {
  return <NavList pathname={usePathname()} {...props} />;
}

function NavList({ pathname, onNavigate, badges }: NavProps & { pathname: string | null }) {
  const item = ({ href, label, icon: Icon }: (typeof NAV_ITEMS)[number] | (typeof NAV_SECONDARY)[number], small = false) => {
    const active = pathname !== null && isActivePath(pathname, href);
    return (
      <Link
        key={href}
        href={href}
        onClick={onNavigate}
        className={cn(
          "flex items-center gap-2.5 rounded-lg px-3 font-medium text-sidebar-foreground/80 transition-colors hover:bg-sidebar-accent hover:text-sidebar-foreground",
          small ? "h-9 text-[13px] text-sidebar-foreground/65" : "h-10 text-sm",
          active && "bg-sidebar-accent text-sidebar-foreground",
        )}
      >
        <Icon className={cn(small ? "size-4" : "size-[18px]", active && "text-primary")} />
        {label}
        {badges?.[href]}
      </Link>
    );
  };
  return (
    <nav className="flex flex-col gap-1">
      <Link
        href="/character/new"
        onClick={onNavigate}
        className="bg-brand mb-2 flex h-10 items-center justify-center gap-1.5 rounded-xl text-sm font-semibold text-white shadow-lg shadow-primary/20 transition hover:brightness-110"
      >
        <Plus className="size-4" /> 캐릭터 제작
      </Link>
      {NAV_ITEMS.map((i) => item(i))}
      <div className="my-2 h-px bg-sidebar-border" />
      {NAV_SECONDARY.map((i) => item(i, true))}
    </nav>
  );
}
