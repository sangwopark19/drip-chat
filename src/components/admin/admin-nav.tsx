"use client";

import { Suspense } from "react";
import { AdminLink as Link } from "@/components/admin/navigation";
import { usePathname } from "next/navigation";
import {
  BadgeCheck,
  ChartNoAxesCombined,
  Bot,
  ChartColumn,
  CircleDollarSign,
  Flag,
  Gift,
  Hammer,
  Hash,
  Image as ImageIcon,
  LayoutDashboard,
  LayoutGrid,
  LayoutList,
  Megaphone,
  MessagesSquare,
  PanelsTopLeft,
  PartyPopper,
  Receipt,
  Settings,
  Sparkles,
  ThumbsUp,
  Ticket,
  Users,
  Wallet,
} from "lucide-react";
import { cn } from "@/lib/utils";

export type AdminNavCounts = { reports: number; reviews: number; payouts: number; tagRequests: number; feedback: number; refunds: number; covers: number };

type CountKey = keyof AdminNavCounts;

const GROUPS: { label: string; items: { href: string; label: string; icon: typeof Users; count?: CountKey }[] }[] = [
  {
    label: "개요",
    items: [
      { href: "/admin", label: "대시보드", icon: LayoutDashboard },
      { href: "/admin/analytics", label: "방문 분석", icon: ChartColumn },
      { href: "/admin/analytics/ads", label: "광고비·가입", icon: ChartNoAxesCombined },
      { href: "/admin/costs", label: "AI 원가", icon: CircleDollarSign },
    ],
  },
  {
    label: "사용자",
    items: [
      { href: "/admin/users", label: "사용자", icon: Users },
      { href: "/admin/feedback-inbox", label: "받은 피드백", icon: MessagesSquare, count: "feedback" },
      { href: "/admin/adult", label: "성인 인증", icon: BadgeCheck },
      { href: "/admin/payouts", label: "정산", icon: Wallet, count: "payouts" },
      { href: "/admin/orders", label: "주문", icon: Receipt, count: "refunds" },
    ],
  },
  {
    label: "콘텐츠",
    items: [
      { href: "/admin/characters", label: "캐릭터", icon: Sparkles, count: "reviews" },
      { href: "/admin/reports", label: "신고", icon: Flag, count: "reports" },
      { href: "/admin/tags", label: "태그", icon: Hash, count: "tagRequests" },
      { href: "/admin/feedback", label: "답변 평가", icon: ThumbsUp },
    ],
  },
  {
    label: "홈 구성",
    items: [
      { href: "/admin/notices", label: "공지", icon: Megaphone },
      { href: "/admin/dev-notes", label: "개발자 노트", icon: Hammer },
      { href: "/admin/banners", label: "배너", icon: PanelsTopLeft },
      { href: "/admin/public-covers", label: "공개 표지 심사", icon: BadgeCheck, count: "covers" },
      { href: "/admin/home-lineup", label: "홈 캐릭터", icon: LayoutGrid },
      { href: "/admin/home-sections", label: "홈 섹션", icon: LayoutList },
      { href: "/admin/events", label: "이벤트", icon: PartyPopper },
      { href: "/admin/coupons", label: "쿠폰", icon: Ticket },
      { href: "/admin/grants", label: "일괄 지급", icon: Gift },
    ],
  },
  {
    label: "시스템",
    items: [
      { href: "/admin/models", label: "AI 모델", icon: Bot },
      { href: "/admin/image-models", label: "이미지 모델", icon: ImageIcon },
      { href: "/admin/settings", label: "설정", icon: Settings },
    ],
  },
];

/** usePathname()은 Suspense 안에서만 읽고, 프리렌더에는 활성 표시 없는 메뉴를 쓴다. */
export function AdminNav({ counts }: { counts: AdminNavCounts }) {
  return (
    <Suspense fallback={<NavBody pathname={null} counts={counts} />}>
      <ActiveNav counts={counts} />
    </Suspense>
  );
}

function ActiveNav({ counts }: { counts: AdminNavCounts }) {
  return <NavBody pathname={usePathname()} counts={counts} />;
}

const isActive = (pathname: string | null, href: string) =>
  pathname !== null && (pathname === href || (href !== "/admin" && pathname.startsWith(`${href}/`) &&
    !(href === "/admin/analytics" && pathname.startsWith("/admin/analytics/ads"))));

function NavBody({ pathname, counts }: { pathname: string | null; counts: AdminNavCounts }) {
  return (
    <>
      {/* 모바일·태블릿: 가로 스크롤 칩 */}
      <nav aria-label="관리자 메뉴" className="-mx-4 flex gap-1.5 overflow-x-auto px-4 pb-1 scrollbar-none sm:-mx-6 sm:px-6 lg:hidden">
        {GROUPS.flatMap((g) => g.items).map((item) => {
          const active = isActive(pathname, item.href);
          const n = item.count ? counts[item.count] : 0;
          return (
            <Link
              key={item.href}
              href={item.href}
              className={cn(
                "flex h-8 shrink-0 items-center gap-1.5 rounded-full border px-3 text-[13px] font-medium",
                active ? "border-primary/50 bg-primary/15 text-foreground" : "border-border/70 text-muted-foreground",
              )}
            >
              <item.icon className="size-3.5" />
              {item.label}
              {n > 0 && <span className="rounded-full bg-primary px-1.5 text-[10px] leading-4 text-primary-foreground">{n}</span>}
            </Link>
          );
        })}
      </nav>

      {/* 데스크톱: 세로 메뉴 */}
      <nav aria-label="관리자 메뉴" className="sticky top-[calc(var(--header-height)+1.5rem)] hidden w-44 shrink-0 flex-col gap-4 self-start lg:flex">
        {GROUPS.map((group) => (
          <div key={group.label} className="flex flex-col gap-0.5">
            <p className="px-2.5 pb-1 text-[11px] font-semibold text-muted-foreground/80">{group.label}</p>
            {group.items.map((item) => {
              const active = isActive(pathname, item.href);
              const n = item.count ? counts[item.count] : 0;
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  className={cn(
                    "flex h-9 items-center gap-2 rounded-lg px-2.5 text-sm font-medium text-muted-foreground transition-colors hover:bg-accent hover:text-foreground",
                    active && "bg-accent text-foreground",
                  )}
                >
                  <item.icon className={cn("size-4", active && "text-primary")} />
                  <span className="flex-1">{item.label}</span>
                  {n > 0 && (
                    <span className="min-w-5 rounded-full bg-primary px-1.5 text-center text-[11px] leading-5 text-primary-foreground tabular-nums">
                      {n > 99 ? "99+" : n}
                    </span>
                  )}
                </Link>
              );
            })}
          </div>
        ))}
      </nav>
    </>
  );
}
