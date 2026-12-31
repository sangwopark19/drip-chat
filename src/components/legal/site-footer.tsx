import { Suspense } from "react";
import Link from "next/link";
import { DevNoteNavBadge } from "@/components/dev-notes/dev-note-nav-badge";
import { ThemeMenu } from "@/components/layout/theme-menu";
import { APP_NAME, POINT_NAME } from "@/lib/config";
import { cn } from "@/lib/utils";
import { companyRows } from "./company";

/** 하단·왼쪽 메뉴에 없는 목적지. 로그인하지 않아도 여기서 모두 갈 수 있다 */
const GROUPS = [
  {
    label: "서비스 안내",
    links: [
      { href: "/events", label: "이벤트" },
      { href: "/notices", label: "공지사항" },
      { href: "/dev-notes", label: "개발자 노트" },
      { href: "/pricing", label: "요금 안내" },
      { href: "/store", label: `${POINT_NAME} 충전` },
      { href: "/feedback", label: "피드백함" },
      { href: "/creator-club", label: "제작자 클럽" },
      { href: "/ai-image", label: "AI 이미지" },
      { href: "/random", label: "랜덤 캐릭터" },
    ],
  },
  {
    label: "약관 및 정책",
    links: [
      { href: "/policy/terms", label: "이용약관" },
      { href: "/policy/privacy", label: "개인정보처리방침", strong: true },
      { href: "/policy/cookies", label: "쿠키 정책" },
      { href: "/policy/community", label: "커뮤니티 가이드라인" },
      { href: "/policy/character-creation", label: "캐릭터 제작 정책" },
      { href: "/policy/creator", label: "제작자 운영 정책" },
      { href: "/policy/youth", label: "청소년 보호 정책" },
      { href: "/policy/marketing", label: "마케팅 정보 수신 동의" },
    ],
  },
];

/** 사이트 하단: 안내·정책 링크, 화면 테마, 사업자 정보 */
export function SiteFooter({ className }: { className?: string }) {
  return (
    <footer className={cn("border-t border-border py-6 text-xs leading-relaxed text-muted-foreground", className)}>
      <div className="catalog-width flex flex-col gap-4">
        {GROUPS.map((group) => (
          <nav key={group.label} aria-label={group.label} className="-mx-2 flex flex-wrap">
            {group.links.map((l) => (
              <Link
                key={l.href}
                href={l.href}
                prefetch={false}
                className={cn("flex min-h-11 items-center gap-1 rounded-full px-2 text-sub hover:text-foreground hover:underline focus-visible:-outline-offset-2", "strong" in l && "font-semibold text-foreground")}
              >
                {l.label}
                {l.href === "/dev-notes" && <Suspense fallback={null}><DevNoteNavBadge /></Suspense>}
              </Link>
            ))}
          </nav>
        ))}
        <ThemeMenu label />
        <dl className="flex flex-wrap gap-x-3 gap-y-1">
          {companyRows().map((row) => (
            <div key={row.field} className="flex gap-1">
              <dt>{row.label}</dt>
              <dd className="break-all text-foreground/80">{row.value}</dd>
            </div>
          ))}
        </dl>
        <p>캐릭터의 답변은 AI가 생성한 창작물이며 사실과 다를 수 있어요. © {APP_NAME}</p>
      </div>
    </footer>
  );
}
