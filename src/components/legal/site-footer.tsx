import Link from "next/link";
import { APP_NAME } from "@/lib/config";
import { cn } from "@/lib/utils";
import { companyRows } from "./company";

const LINKS = [
  { href: "/pricing", label: "요금 안내" },
  { href: "/policy/terms", label: "이용약관" },
  { href: "/policy/privacy", label: "개인정보처리방침", strong: true },
  { href: "/policy/cookies", label: "쿠키 정책" },
  { href: "/policy/community", label: "커뮤니티 가이드라인" },
  { href: "/policy/character-creation", label: "캐릭터 제작 정책" },
  { href: "/policy/creator", label: "제작자 운영 정책" },
  { href: "/policy/youth", label: "청소년 보호 정책" },
  { href: "/policy/marketing", label: "마케팅 정보 수신 동의" },
  { href: "/notices", label: "공지사항" },
  { href: "/dev-notes", label: "개발자 노트" },
  { href: "/feedback", label: "피드백함" },
];

/** 사이트 하단: 정책·공지 링크와 사업자 정보 (정적 컴포넌트, Suspense 불필요) */
export function SiteFooter({ className }: { className?: string }) {
  return (
    <footer
      className={cn("border-t border-border/60 px-[var(--catalog-gutter)] py-8 text-xs leading-relaxed text-muted-foreground", className)}
    >
      <div className="mx-auto flex w-full max-w-5xl flex-col gap-4">
        <nav aria-label="정책 및 안내" className="flex flex-wrap gap-x-4 gap-y-2">
          {LINKS.map((l) => (
            <Link
              key={l.href}
              href={l.href}
              prefetch={false}
              className={cn("-my-1 py-1 hover:text-foreground hover:underline", l.strong && "font-semibold text-foreground/80")}
            >
              {l.label}
            </Link>
          ))}
        </nav>
        <dl className="flex flex-wrap gap-x-3 gap-y-1">
          {companyRows().map((row) => (
            <div key={row.field} className="flex gap-1">
              <dt className="text-muted-foreground">{row.label}</dt>
              <dd className="break-all text-foreground/80">{row.value}</dd>
            </div>
          ))}
        </dl>
        <p className="text-muted-foreground">캐릭터의 답변은 AI가 생성한 창작물이며 사실과 다를 수 있어요. © {APP_NAME}</p>
      </div>
    </footer>
  );
}
