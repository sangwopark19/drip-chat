import type { ReactNode } from "react";
import Link from "next/link";
import { Logo } from "@/components/brand/logo";
import { PosterImage } from "@/components/character/poster-image";
import { PairingBadge } from "@/components/character/character-card";
import { ThemeMenu } from "@/components/layout/theme-menu";
import { pairingBadges } from "@/lib/pairing";
import { cn } from "@/lib/utils";
import type { AuthCharacter } from "./auth-character";

/*
 * 로그인·가입·비밀번호 찾기 화면의 틀 (새 홈 결: 명조 대사·절제된 색, 빛 번짐·반투명 카드 없음).
 * 캐릭터 맥락이 있으면 넓은 화면은 반으로 나눠 왼쪽에 캐릭터를, 좁은 화면은 폼 위에 캐릭터 띠를 둔다.
 * 맥락이 없으면 폼만 가운데에 둔다. 명조 변수(homeSerif)는 (auth)/layout.tsx가 건다.
 */
export function AuthShell({ character, children }: { character?: AuthCharacter | null; children: ReactNode }) {
  return (
    <div className={cn("min-h-dvh", character && "lg:grid lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]")}>
      {character && (
        <aside className="sticky top-0 hidden h-dvh flex-col overflow-y-auto border-r border-border/60 px-10 py-5 lg:flex">
          <Logo className="self-start" />
          <div className="flex flex-1 items-center justify-center py-8">
            <CharacterFeature character={character} />
          </div>
        </aside>
      )}
      {/* 휴대폰에서 이메일 가입을 펼치면(data-email-open) 위쪽 안내를 접어 가입 버튼이 첫 화면에 들어오게 한다 */}
      <div className="group/auth relative flex min-h-dvh min-w-0 flex-col px-4 sm:px-6 lg:px-10">
        {/* 나눈 화면에서는 로고가 왼쪽에 있으니 오른쪽 상단바를 띄워 겹치고(클릭은 테마 버튼만 받는다), 1440×900에서도 가입 버튼이 첫 화면에 들어오게 한다 */}
        <header
          className={cn(
            "flex h-14 shrink-0 items-center justify-between",
            character && "lg:pointer-events-none lg:absolute lg:inset-x-10 lg:top-0 lg:z-10",
          )}
        >
          <Logo className={cn(character && "lg:invisible")} />
          {character?.intent === "guest" && (
            <div className="flex min-w-0 flex-1 items-center justify-end gap-2 px-3 lg:hidden">
              <span className="shrink-0 text-xs text-muted-foreground">이어갈 대화</span>
              <span className="truncate text-sm font-semibold">{character.name}</span>
            </div>
          )}
          <div className="pointer-events-auto">
            <ThemeMenu />
          </div>
        </header>
        {character && character.intent !== "guest" && <CharacterStrip character={character} className="mx-auto mt-1 w-full max-w-[25rem] group-has-[[data-email-open]]/auth:hidden lg:hidden" />}
        <main className={cn("mx-auto flex w-full max-w-[25rem] flex-1 flex-col justify-center py-3 sm:py-6", character ? "lg:pb-8 lg:pt-16" : "lg:py-8")}>{children}</main>
        <AuthFooter />
      </div>
    </div>
  );
}

function AuthFooter() {
  return (
    <footer className="mx-auto flex w-full max-w-[25rem] flex-col items-center gap-2 pb-8 pt-4 text-center text-xs leading-relaxed text-muted-foreground">
      <p>캐릭터의 답변은 AI가 생성한 창작물입니다. 만 14세 이상만 이용할 수 있어요.</p>
      <nav aria-label="정책" className="flex gap-3">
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
    </footer>
  );
}

/** 대화 시작으로 왔는지, 상세 화면의 다른 동작(좋아요·팔로우·댓글)으로 왔는지에 따라 이름표를 고른다 */
function contextLabel(character: AuthCharacter) {
  if (character.intent === "guest") return "이어갈 대화";
  return character.intent === "chat" ? "선택한 시작 설정" : "보던 작품";
}

function Marks({ character, className }: { character: AuthCharacter; className?: string }) {
  const badges = pairingBadges(character.pairing);
  if (!character.isOfficial && !badges.length) return null;
  return (
    <span className={cn("flex items-center gap-1", className)}>
      {character.isOfficial && (
        <span className="flex h-4 shrink-0 items-center rounded bg-foreground px-1 text-[10px] font-bold leading-none text-background">공식</span>
      )}
      {badges.map((b) => (
        <PairingBadge key={b} label={b} />
      ))}
    </span>
  );
}

function Cover({ src, className }: { src: string | null; className?: string }) {
  return (
    <span className={cn("work-profile-artwork relative block aspect-[3/4] shrink-0 overflow-hidden rounded-[10px] bg-muted", className)}>
      <PosterImage src={src} priority />
    </span>
  );
}

function Selection({ character }: { character: AuthCharacter }) {
  return (
    <figcaption className="flex min-w-0 flex-col gap-1 lg:items-center lg:gap-2">
      <span className="text-xs text-muted-foreground lg:text-sm">{contextLabel(character)}</span>
      <span className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 lg:justify-center">
        <span className="break-words font-serif text-lg font-bold tracking-tight lg:text-[28px]">{character.name}</span>
        <Marks character={character} />
      </span>
      {character.scenarioTitle && <span className="text-[15px] font-semibold text-primary lg:text-lg">{character.scenarioTitle}</span>}
      {character.quote && <p className="work-intro-text hidden font-serif text-lg leading-relaxed lg:block">“{character.quote}”</p>}
    </figcaption>
  );
}

function CharacterFeature({ character }: { character: AuthCharacter }) {
  return (
    <figure className="flex w-full max-w-[25rem] flex-col items-center gap-5 text-center">
      <Cover src={character.imageUrl} className="w-[min(21rem,44dvh)] max-w-full" />
      <Selection character={character} />
    </figure>
  );
}

function CharacterStrip({ character, className }: { character: AuthCharacter; className?: string }) {
  return (
    <figure className={cn("flex items-center gap-4 border-y py-3", className)}>
      <Cover src={character.imageUrl} className="w-[60px]" />
      <Selection character={character} />
    </figure>
  );
}

/** 회원가입 ↔ 로그인 전환. 두 화면 주소(/signup·/login)는 그대로 두고 돌아갈 곳(next)을 이어 준다 */
export function AuthSwitch({ mode, signupHref, loginHref }: { mode: "login" | "signup"; signupHref: string; loginHref: string }) {
  const item = "flex h-11 flex-1 items-center justify-center -mb-px border-b-2 text-[15px] font-semibold transition-colors motion-reduce:transition-none outline-none focus-visible:ring-2 focus-visible:ring-ring";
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
