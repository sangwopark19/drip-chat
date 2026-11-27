import Link from "next/link";
import { ThemeMenu } from "@/components/layout/theme-menu";
import { Logo } from "@/components/brand/logo";

/** 로그인·가입 전용 레이아웃: 사이드바 없이 가운데 카드만 둔다. */
export default function AuthLayout({ children }: LayoutProps<"/">) {
  return (
    <div className="relative flex min-h-dvh flex-col items-center overflow-hidden px-4 py-10 sm:py-16">
      <div
        aria-hidden
        className="pointer-events-none absolute left-1/2 top-[-12rem] size-[36rem] -translate-x-1/2 rounded-full bg-brand opacity-[0.13] blur-3xl"
      />
      <div className="absolute right-4 top-3 z-10"><ThemeMenu /></div>
      <Logo className="relative mb-8 scale-110" />
      <div className="relative w-full max-w-sm rounded-2xl border border-border/70 bg-card/80 p-6 shadow-2xl shadow-black/30 backdrop-blur sm:p-7">
        {children}
      </div>
      <p className="relative mt-8 max-w-sm text-center text-[11px] leading-relaxed text-muted-foreground/70">
        캐릭터의 답변은 AI가 생성한 창작물입니다. 만 14세 이상만 이용할 수 있어요.
      </p>
      <nav aria-label="정책" className="relative mt-2 flex gap-3 text-[11px] text-muted-foreground/70">
        <Link href="/policy/terms" className="hover:text-foreground hover:underline">
          이용약관
        </Link>
        <Link href="/policy/privacy" className="font-semibold hover:text-foreground hover:underline">
          개인정보처리방침
        </Link>
        <Link href="/notices" className="hover:text-foreground hover:underline">
          공지사항
        </Link>
      </nav>
    </div>
  );
}
