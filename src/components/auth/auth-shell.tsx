import type { ReactNode } from "react";
import Link from "next/link";
import { Logo } from "@/components/brand/logo";
import { PosterImage } from "@/components/character/poster-image";
import { FaceImg } from "@/components/common/face-img";
import { ThemeMenu } from "@/components/layout/theme-menu";
import { cn } from "@/lib/utils";
import { AuthBack } from "./auth-back";
import type { AuthCharacter } from "./auth-character";

/*
 * 로그인·가입·비밀번호 찾기 화면의 틀.
 * 캐릭터 맥락이 있으면 넓은 화면은 반으로 나눠 왼쪽에 표지와 대사를 둔다. 얼굴과 안내 한 줄은 폼 위(AuthContext)에 있다.
 * brand면 상단바의 로고를 빼고 본문의 로고와 슬로건(AuthBrand)을 쓴다. 탈퇴 대기처럼 돌아갈 화면이 없으면 back을 끈다.
 */
export function AuthShell({ character, brand = false, back = true, children }: {
  character?: AuthCharacter | null; brand?: boolean; back?: boolean; children: ReactNode;
}) {
  return (
    <div className={cn("min-h-dvh", character && "lg:grid lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]")}>
      {character && (
        <aside className="sticky top-0 hidden h-dvh flex-col items-center justify-center gap-6 overflow-y-auto border-r border-border/60 px-10 py-8 text-center lg:flex">
          <span className="relative block aspect-[3/4] w-[min(21rem,48dvh)] max-w-full shrink-0 overflow-hidden rounded-poster bg-muted">
            <PosterImage src={character.imageUrl} priority />
          </span>
          {character.quote && <p className="max-w-[25rem] font-serif text-quote break-keep">“{character.quote}”</p>}
        </aside>
      )}
      {/* 휴대폰에서 이메일 가입을 펼치면(data-email-open) 위쪽 안내를 접어 가입 버튼이 첫 화면에 들어오게 한다 */}
      <div className="group/auth flex min-h-dvh min-w-0 flex-col px-4 sm:px-6 lg:px-10">
        <header className="flex h-14 shrink-0 items-center">
          {back && <AuthBack />}
          {!brand && <Logo />}
          <div className="ml-auto"><ThemeMenu /></div>
        </header>
        <main className="mx-auto flex w-full max-w-[25rem] flex-1 flex-col justify-center py-3 sm:py-6">{children}</main>
        <AuthFooter />
      </div>
    </div>
  );
}

/** 작품에서 오지 않았을 때 폼 위에 두는 로고와 슬로건 */
export function AuthBrand() {
  return (
    <div className="flex flex-col items-center gap-1 pb-2 max-lg:group-has-[[data-email-open]]/auth:hidden">
      <Logo />
      <p className="font-serif text-line font-medium">자꾸 아른거린다면, 아른</p>
    </div>
  );
}

/**
 * 어느 작품에서 왔는지와, 가입이나 로그인을 마치면 어떻게 되는지 한 줄. 체험방에서 왔으면 가입 벽의 문구를 이어 쓴다.
 * 이 브라우저의 체험인지 확인되지 않으면(unsure) 이어진다고 약속하지 않고 이름만 보여 준다.
 */
export function AuthContext({ character, action, unsure = false }: { character: AuthCharacter; action: "가입" | "로그인"; unsure?: boolean }) {
  const line = character.intent === "guest" ? "이 대화가 그대로 이어져요" : character.intent === "chat" ? "바로 대화를 시작해요" : "보던 작품으로 돌아가요";
  return (
    <div className="flex items-center gap-3 max-lg:group-has-[[data-email-open]]/auth:hidden">
      <FaceImg src={character.face.src} face={character.face.frame} name={character.name} className="size-14" />
      <div className="min-w-0">
        <p className={cn("truncate", unsure ? "text-name" : "text-sub text-muted-foreground")}>{character.name}{character.scenarioTitle && ` · ${character.scenarioTitle}`}</p>
        {!unsure && <p className="text-name break-keep">{action}하면 {line}</p>}
      </div>
    </div>
  );
}

const FOOTER_LINK = "inline-flex min-h-11 items-center px-2.5 hover:text-foreground hover:underline";

function AuthFooter() {
  return (
    <footer className="mx-auto flex w-full max-w-[25rem] flex-col items-center pt-3 pb-[max(1rem,env(safe-area-inset-bottom))] text-center text-xs leading-relaxed text-muted-foreground">
      <p className="text-balance break-keep">캐릭터의 답변은 AI가 생성한 창작물입니다. 만 14세 이상만 이용할 수 있어요.</p>
      <nav aria-label="정책" className="flex">
        <Link href="/policy/terms" className={FOOTER_LINK}>이용약관</Link>
        <Link href="/policy/privacy" className={cn(FOOTER_LINK, "font-semibold")}>개인정보처리방침</Link>
        <Link href="/notices" className={FOOTER_LINK}>공지사항</Link>
      </nav>
    </footer>
  );
}

/** 회원가입 ↔ 로그인 전환. 두 화면 주소(/signup·/login)는 그대로 두고 돌아갈 곳(next)을 이어 준다 */
export function AuthSwitch({ mode, signupHref, loginHref }: { mode: "login" | "signup"; signupHref: string; loginHref: string }) {
  const item = "flex h-11 flex-1 items-center justify-center -mb-px border-b-2 text-body font-semibold transition-colors motion-reduce:transition-none outline-none focus-visible:ring-2 focus-visible:ring-ring";
  const on = "border-primary text-primary";
  const off = "border-transparent text-muted-foreground hover:text-foreground";
  return (
    <nav aria-label="회원가입·로그인 전환" className="flex border-b max-lg:group-has-[[data-email-open]]/auth:hidden">
      <Link href={signupHref} replace scroll={false} aria-current={mode === "signup" ? "page" : undefined} className={cn(item, mode === "signup" ? on : off)}>
        회원가입
      </Link>
      <Link href={loginHref} replace scroll={false} aria-current={mode === "login" ? "page" : undefined} className={cn(item, mode === "login" ? on : off)}>
        로그인
      </Link>
    </nav>
  );
}
