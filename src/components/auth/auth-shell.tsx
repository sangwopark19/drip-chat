import type { ReactNode } from "react";
import Link from "next/link";
import { AreunMark, Logo } from "@/components/brand/logo";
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
    <div className={cn("min-h-dvh", character && "lg:grid lg:grid-cols-2")}>
      {character && (
        <aside className="sticky top-0 hidden h-dvh flex-col border-r border-border/60 bg-muted/40 px-10 py-5 lg:flex">
          <Logo className="self-start" />
          <div className="flex min-h-0 flex-1 items-center justify-center py-8">
            <CharacterFeature character={character} />
          </div>
        </aside>
      )}
      <div className="relative flex min-h-dvh min-w-0 flex-col px-4 sm:px-6 lg:px-10">
        {/* 나눈 화면에서는 로고가 왼쪽에 있으니 오른쪽 상단바를 띄워 겹치고(클릭은 테마 버튼만 받는다), 1440×900에서도 가입 버튼이 첫 화면에 들어오게 한다 */}
        <header
          className={cn(
            "flex h-14 shrink-0 items-center justify-between",
            character && "lg:pointer-events-none lg:absolute lg:inset-x-10 lg:top-0 lg:z-10",
          )}
        >
          <Logo className={cn(character && "lg:invisible")} />
          <div className="pointer-events-auto">
            <ThemeMenu />
          </div>
        </header>
        {character && <CharacterStrip character={character} className="mx-auto mt-1 w-full max-w-[25rem] lg:hidden" />}
        <main className={cn("mx-auto flex w-full max-w-[25rem] flex-1 flex-col justify-center py-3 sm:py-6", character ? "lg:pb-8 lg:pt-16" : "lg:py-8")}>{children}</main>
        <AuthFooter />
      </div>
    </div>
  );
}

function AuthFooter() {
  return (
    <footer className="mx-auto flex w-full max-w-[25rem] flex-col items-center gap-2 pb-8 pt-4 text-center text-[11px] leading-relaxed text-muted-foreground/80">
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
  return character.intent === "chat" ? "지금 대화하려는 캐릭터" : "지금 보던 캐릭터";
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
    <span className={cn("flex shrink-0 items-center justify-center overflow-hidden border border-black/5 bg-muted", className)}>
      {src ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={src} alt="" className="size-full object-cover object-top" />
      ) : (
        <AreunMark className="size-1/3 opacity-30" />
      )}
    </span>
  );
}

/** 넓은 화면 왼쪽: 큰 표지·명조 이름·대사 */
function CharacterFeature({ character }: { character: AuthCharacter }) {
  return (
    <figure className="flex w-full max-w-[22rem] flex-col items-center gap-5 text-center">
      <span className="rounded-full border border-border/70 bg-card px-3.5 py-1.5 text-xs font-medium text-muted-foreground shadow-sm">
        {contextLabel(character)}
      </span>
      <Cover src={character.imageUrl} className="aspect-[3/4] w-full max-w-[17rem] rounded-[20px] shadow-sm xl:max-w-[19rem]" />
      <figcaption className="flex flex-col items-center gap-2">
        <Marks character={character} />
        <span className="font-serif text-3xl font-bold tracking-tight">{character.name}</span>
        {character.quote && (
          <p className="font-serif text-lg leading-relaxed tracking-tight text-foreground/80">{`“${character.quote}”`}</p>
        )}
        {character.scenarioTitle && (
          <span className="mt-1 text-xs text-muted-foreground">
            <span className="font-semibold text-foreground/80">{character.scenarioTitle}</span> 첫 장면
          </span>
        )}
      </figcaption>
    </figure>
  );
}

/** 좁은 화면: 폼 위 캐릭터 띠 */
function CharacterStrip({ character, className }: { character: AuthCharacter; className?: string }) {
  return (
    <figure className={cn("flex items-center gap-3 rounded-2xl border border-border/70 bg-card p-3 shadow-sm", className)}>
      <Cover src={character.imageUrl} className="h-[4.5rem] w-[3.375rem] rounded-lg" />
      <figcaption className="flex min-w-0 flex-col gap-0.5">
        <span className="text-[11px] text-muted-foreground">{contextLabel(character)}</span>
        <span className="flex min-w-0 items-center gap-1.5">
          <span className="truncate font-serif text-base font-bold">{character.name}</span>
          <Marks character={character} />
        </span>
        {character.quote && (
          <p className="line-clamp-2 font-serif text-[13px] leading-snug tracking-tight text-foreground/75">{`“${character.quote}”`}</p>
        )}
        {character.scenarioTitle && !character.quote && (
          <span className="truncate text-[11px] text-muted-foreground">
            <span className="font-semibold text-foreground/80">{character.scenarioTitle}</span> 첫 장면
          </span>
        )}
      </figcaption>
    </figure>
  );
}

/** 회원가입 ↔ 로그인 전환. 두 화면 주소(/signup·/login)는 그대로 두고 돌아갈 곳(next)을 이어 준다 */
export function AuthSwitch({ mode, signupHref, loginHref }: { mode: "login" | "signup"; signupHref: string; loginHref: string }) {
  const item = "flex h-11 flex-1 items-center justify-center rounded-[10px] text-sm font-semibold transition outline-none focus-visible:ring-2 focus-visible:ring-ring";
  const on = "bg-foreground text-background shadow-sm";
  const off = "text-foreground hover:bg-card";
  return (
    <nav aria-label="회원가입·로그인 전환" className="flex gap-1 rounded-xl border border-border/60 bg-muted/60 p-1">
      <Link href={signupHref} replace scroll={false} aria-current={mode === "signup" ? "page" : undefined} className={cn(item, mode === "signup" ? on : off)}>
        회원가입
      </Link>
      <Link href={loginHref} replace scroll={false} aria-current={mode === "login" ? "page" : undefined} className={cn(item, mode === "login" ? on : off)}>
        로그인
      </Link>
    </nav>
  );
}
