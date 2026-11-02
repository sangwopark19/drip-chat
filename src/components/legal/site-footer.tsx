import Link from "next/link";
import { APP_NAME } from "@/lib/config";
import { cn } from "@/lib/utils";
import { companyInfoUrl, companyRows } from "./company";
import { CompanyInfoLink } from "./company-info-link";

const LINKS = [
  { href: "/policy/terms", label: "이용약관" },
  { href: "/policy/privacy", label: "개인정보처리방침", strong: true },
  { href: "/policy/cookies", label: "쿠키 정책" },
  { href: "/policy/community", label: "커뮤니티 가이드라인" },
  { href: "/policy/character-creation", label: "캐릭터 제작 정책" },
  { href: "/policy/creator", label: "크리에이터 운영 정책" },
  { href: "/policy/youth", label: "청소년 보호 정책" },
  { href: "/policy/marketing", label: "마케팅 정보 수신 동의" },
  { href: "/notices", label: "공지사항" },
];

/** 사이트 하단: 정책·공지 링크와 사업자 정보 (정적 컴포넌트, Suspense 불필요) */
export function SiteFooter({ className }: { className?: string }) {
  return (
    <footer
      className={cn("border-t border-border/60 px-4 py-8 text-[11px] leading-relaxed text-muted-foreground sm:px-6", className)}
    >
      <div className="mx-auto flex w-full max-w-5xl flex-col gap-4">
        <nav aria-label="정책 및 안내" className="flex flex-wrap gap-x-3 gap-y-1.5">
          {LINKS.map((l) => (
            <Link
              key={l.href}
              href={l.href}
              className={cn("hover:text-foreground hover:underline", l.strong && "font-semibold text-foreground/80")}
            >
              {l.label}
            </Link>
          ))}
        </nav>
        <dl className="flex flex-wrap gap-x-3 gap-y-1">
          {companyRows().map((row) => (
            <div key={row.field} className="flex gap-1">
              <dt className="text-muted-foreground/70">{row.label}</dt>
              <dd className="break-all">
                {row.value}
                {row.field === "regNo" && <CompanyInfoLink url={companyInfoUrl()} />}
              </dd>
            </div>
          ))}
        </dl>
        <p className="text-muted-foreground/70">캐릭터의 답변은 AI가 생성한 창작물이며 사실과 다를 수 있어요. © {APP_NAME}</p>
      </div>
    </footer>
  );
}
