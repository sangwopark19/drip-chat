"use client";

import { createContext, use, useId, useLayoutEffect, useRef, useState } from "react";
import { useFormStatus } from "react-dom";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { LinkTabs } from "@/components/creator/link-tabs";
import { ArrowLeft, ChevronDown, Loader2, UserRound } from "lucide-react";
import { Button } from "@/components/ui/button";
import { RecommendedPersonas, type Reader } from "./recommended-personas";
import { startChat } from "@/app/(main)/chat/actions";
import { ReplySegments } from "@/components/chat/reply-segments";
import type { publicScene } from "@/lib/opening-scene";
import { cn } from "@/lib/utils";

/*
 * 캐릭터 상세의 시작 영역. 고른 시작 설정을 세 곳이 함께 쓴다:
 * 시작 설정 카드(ScenarioPicker) → 대화 버튼 줄(StartActions) → 프로필 탭의 첫 장면 전체(ScenarioScene).
 * 세 컴포넌트는 서버 컴포넌트 사이사이에 놓이므로, 고른 번호는 StartChatProvider의 컨텍스트로 나눈다.
 */

/** 시작 설정 카드에 보여 줄 요약 (서버에서 만든다: 이름 자리를 채우고 마크다운·상태 태그를 걷어 낸 글) */
export type ScenarioCardData = {
  id: string;
  title: string;
  /** 날짜 · 장소 */
  meta: string;
  /** 첫 상황(없으면 첫 대사) 앞부분 */
  preview: string;
  recommendedPersonas?: { name: string; description: string }[];
};

type StartState = {
  index: number;
  setIndex: (index: number) => void;
  /** 내 대화방이 있는 시작 설정 번호 (방은 시작 설정 번호로 찾는다: chat/actions.ts startChat) */
  roomIndexes: readonly number[];
  sceneId?: string;
  selectScene: (id: string) => void;
};

const StartContext = createContext<StartState | null>(null);

export function useStart() {
  const state = use(StartContext);
  if (!state) throw new Error("StartChatProvider 안에서만 쓸 수 있어요");
  return state;
}

/** 처음 고를 시작 설정: 가장 최근에 대화한 방의 시작 설정, 없으면 첫 번째 */
export function StartChatProvider({
  initialIndex,
  sceneIds,
  roomIndexes,
  children,
}: {
  initialIndex: number;
  sceneIds?: string[];
  roomIndexes: readonly number[];
  children: React.ReactNode;
}) {
  const [index, setIndex] = useState(initialIndex);
  function selectScene(id: string) {
    const next = sceneIds?.indexOf(id) ?? -1;
    if (next >= 0) setIndex(next);
  }
  return <StartContext value={{ index, setIndex, selectScene, roomIndexes, sceneId: sceneIds?.[index] }}>{children}</StartContext>;
}

/** 공개 장면만 URL에 넣고, 탭이나 댓글 정렬을 바꿔도 선택한 시작점은 유지한다. */
export function useWorkPath(characterId: string, comments = false) {
  const { sceneId } = useStart();
  const query = new URLSearchParams();
  if (comments) query.set("tab", "comments");
  if (sceneId) query.set("scene", sceneId);
  return `/character/${characterId}${query.size ? "?" + query.toString() : ""}`;
}

export function WorkTabs({ characterId, active, count }: { characterId: string; active: string; count: number }) {
  const profile = useWorkPath(characterId);
  const comments = useWorkPath(characterId, true);
  return (
    <LinkTabs active={active} tabs={[
      { value: "profile", label: "프로필", href: profile },
      { value: "comments", label: "댓글", href: comments, count },
    ]} />
  );
}

export function BackToWorks() {
  const router = useRouter();
  return (
    <button type="button" aria-label="뒤로 가기" className="-ml-2 grid size-11 place-items-center rounded-full hover:bg-muted"
      onClick={() => window.history.length > 1 ? router.back() : router.replace("/")}>
      <ArrowLeft className="size-5" />
    </button>
  );
}

/** 카드에는 설정 이름과 장소를 남기고, 첫 상황은 선택한 설정만 아래에서 읽는다. */
export function ScenarioPicker({ cards, personaHint, compact, reader, showSceneLink }: { showSceneLink?: boolean; reader?: Reader; cards: ScenarioCardData[]; compact?: boolean; personaHint?: "male" | "female" | null }) {
  const { index, setIndex, roomIndexes } = useStart();
  const headingId = useId();
  const [initialIndex] = useState(index);
  return (
    <section className={cn("min-w-0 space-y-3 border-t pt-4", !compact && "mt-5")} aria-labelledby={headingId}>
      <h2 id={headingId} className="text-lg font-bold tracking-tight">시작 설정</h2>
      <div role="radiogroup" aria-labelledby={headingId} className="grid min-w-0 grid-cols-1 gap-2">
        {cards.map((card, i) => (
          <label key={card.id} className={cn(
            "flex min-h-14 min-w-0 scroll-my-24 cursor-pointer items-center gap-3 rounded-[10px] border px-3.5 py-2.5 transition-colors hover:border-primary/50 has-focus-visible:ring-2 has-focus-visible:ring-ring motion-reduce:transition-none",
            index === i && "border-primary bg-primary/[0.07]",
          )}>
            <input type="radio" name={headingId} checked={index === i} value={i} onChange={() => setIndex(i)}
              className="size-4 shrink-0 cursor-pointer accent-primary" />
            <span className="min-w-0 flex-1">
              <span className={cn("block font-semibold", index === i && "text-primary")}>{card.title}</span>
              {(card.meta || card.preview) && <span className="mt-0.5 block truncate text-[13px] text-muted-foreground">
                {card.meta || card.preview.split(/[.。]/, 1)[0]}
              </span>}
            </span>
            {roomIndexes.includes(i) && <span className="shrink-0 text-xs font-semibold text-primary">대화 중</span>}
          </label>
        ))}
      </div>
      <div aria-live="polite" aria-atomic className="work-intro-text text-[15px] leading-[1.72] text-muted-foreground">
        <span className="sr-only">{cards[index]?.title}</span>
        {cards[index]?.preview}
      </div>
      {showSceneLink && (
        <a href="#first-scene" className="inline-flex min-h-10 items-center gap-1 text-sm font-semibold text-primary hover:underline">
          첫 장면과 작품 소개 보기 <ChevronDown className="size-4" />
        </a>
      )}
      {!!cards[index]?.recommendedPersonas?.length && (
        <RecommendedPersonas key={cards[index].id} scene={cards[index].id} items={cards[index].recommendedPersonas!}
          reader={initialIndex === index ? reader : reader && { ...reader, resume: undefined }} />
      )}
      {personaHint && (
        <p className="flex items-start gap-2 rounded-xl border border-primary/20 bg-primary/[0.06] px-3 py-2.5 text-xs leading-relaxed text-foreground/90">
          <UserRound aria-hidden className="mt-px size-3.5 shrink-0 text-primary" />
          <span>
            {personaHint === "male"
              ? "BL 캐릭터예요. 남성 페르소나를 만들어 두면 대화를 시작할 때 자동으로 골라 드려요."
              : "HL 캐릭터예요. 여성 페르소나를 만들어 두면 대화를 시작할 때 자동으로 골라 드려요."}{" "}
            <Link href="/me/personas" className="font-semibold text-primary hover:underline">
              페르소나 만들기
            </Link>
          </span>
        </p>
      )}
    </section>
  );
}

/** 비회원이 가입 없이 대화할 수 있는 작품에서 남은 무료 답변과 하던 대화의 장면 */
export type StartTrial = { left: number; scene?: string };

/** 가입 화면으로 보내기 전에 무료 답변부터 권한다. 이미 회원이면 같은 장면을 고른 채 로그인한다. */
function TrialButtons({ left, talking, moved }: { left: number; talking: boolean; moved: boolean }) {
  const { pending } = useFormStatus();
  return (
    <>
      <Button type="submit" disabled={pending} className="h-12 w-full rounded-[10px] bg-primary px-2 text-base font-semibold text-primary-foreground lg:h-[54px]">
        {pending && <Loader2 className="size-4 motion-safe:animate-spin" aria-hidden />}
        {talking ? "이어서 대화하기" : left > 0 ? "가입 없이 대화해 보기" : "가입하고 대화 시작하기"}
      </Button>
      <p className="flex w-full flex-wrap items-center justify-center gap-x-1 break-keep text-[13px] text-muted-foreground">
        <span>{moved ? "먼저 시작한 장면의 대화로 이어져요" : left > 0 ? `무료 답변 ${left}회` + (talking ? " 남음" : "") : "무료 답변을 모두 썼어요"} · 이미 회원이면</span>
        <button type="submit" name="login" value="1" disabled={pending} className="min-h-8 px-1 font-semibold text-foreground underline underline-offset-4">로그인</button>
      </p>
    </>
  );
}

function SubmitButtons({ ongoing }: { ongoing: boolean }) {
  const { pending } = useFormStatus();
  return (
    <>
      {ongoing && (
        <Button type="submit" name="newRoom" value="1" disabled={pending} variant="outline" className="h-12 rounded-[10px] px-4 text-base lg:h-[54px]">
          새로 시작
        </Button>
      )}
      <Button type="submit" disabled={pending} className="h-12 min-w-0 flex-1 rounded-[10px] bg-primary px-2 text-base font-semibold text-primary-foreground lg:h-[54px]">
        {pending && <Loader2 className="size-4 motion-safe:animate-spin" aria-hidden />}
        {ongoing ? "이어서 대화하기" : "대화 시작하기"}
      </Button>
    </>
  );
}

/** 선택한 장면에 방이 있을 때에만 기존 방·새 방을 구분한다. 하나의 폼으로 양쪽 제출 상태를 함께 잠근다. */
export function StartActions({ characterId, className, invite, trial }: { characterId: string; className?: string; invite?: { id: string; name: string }; trial?: StartTrial }) {
  const { index, sceneId, roomIndexes } = useStart();
  return (
    <form action={startChat} className={cn("flex flex-wrap gap-2", className)}>
      {invite && (
        <label className="flex min-h-9 w-full cursor-pointer items-center gap-2 text-[13px]" data-track-mask>
          <input type="checkbox" className="size-4 shrink-0 accent-primary" name="inviteWork" value={invite.id} />
          {invite.name}님의 초대 코드 담기 · 대화방에서 등록 선택
        </label>
      )}
      <input type="hidden" name="characterId" value={characterId} />
      <input type="hidden" name="scenarioIndex" value={index} />
      <input type="hidden" name="scenarioId" value={sceneId ?? ""} />
      {trial ? <TrialButtons left={trial.left} talking={!!trial.scene} moved={!!trial.scene && trial.scene !== sceneId} />
        : <SubmitButtons ongoing={roomIndexes.includes(index)} />}
    </form>
  );
}

/** 접어 둘 때 보여 줄 높이 */
const SCENE_COLLAPSED = "max-h-[18rem]";

/** 고른 시작 설정의 첫 장면 전체 (날짜·장소, 첫 상황, 첫 대사, 플레이 가이드). 길면 접어 두고 「전체 보기」로 펼친다 */
export function ScenarioScene({ scenarios, className }: { scenarios: ReturnType<typeof publicScene>[]; className?: string }) {
  const { index, sceneId } = useStart();
  const scenario = scenarios[index];
  const bodyId = useId();
  const ref = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [overflows, setOverflows] = useState(false);

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const measure = () => setOverflows(el.scrollHeight - el.clientHeight > 4);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    // 접힌 상자의 크기는 그대로여도 늦게 불러온 에셋 때문에 내용이 길어질 수 있다.
    el.addEventListener("load", measure, true);
    return () => {
      observer.disconnect();
      el.removeEventListener("load", measure, true);
    };
  }, [index]);

  if (!scenario) return null;
  const resolveSpeaker = (name: string) => scenario.faces.find((face) => face.name === name) ?? null;
  const collapsed = !open;
  return (
    <section id={sceneId ? "first-scene" : undefined} tabIndex={-1} className={cn("flex scroll-mt-24 flex-col gap-3", className)} aria-label="첫 장면">
      <h2 className="flex min-w-0 items-baseline gap-2 text-base font-bold tracking-tight">
        <span className="truncate">{scenario.title || `시작 상황 ${index + 1}`}</span>
        <span className="shrink-0 text-xs font-medium text-muted-foreground">첫 장면</span>
      </h2>
      <div className="relative rounded-2xl border border-border/60 bg-card shadow-[0_2px_12px_rgb(0_0_0/0.04)]">
        <div id={bodyId} ref={ref} className={cn("flex flex-col gap-3 p-4 text-sm lg:p-5", collapsed && cn(SCENE_COLLAPSED, "overflow-hidden"))}>
          {scenario.meta && <p className="text-xs text-muted-foreground">{scenario.meta}</p>}
          {scenario.situation.length > 0 && (
            <ReplySegments source="situation" segments={scenario.situation} character={scenario.first} resolveSpeaker={resolveSpeaker} textClassName="leading-relaxed" />
          )}
          {scenario.opening.length > 0 && (
            <ReplySegments source="opening" segments={scenario.opening} character={scenario.first} resolveSpeaker={resolveSpeaker} textClassName="leading-relaxed" />
          )}
          {scenario.playGuide && <p className="whitespace-pre-wrap break-words rounded-xl bg-muted/60 px-3 py-2.5 text-xs leading-relaxed text-muted-foreground">💡 {scenario.playGuide}</p>}
        </div>
        {collapsed && overflows && (
          <div aria-hidden className="pointer-events-none absolute inset-x-0 bottom-0 h-16 rounded-b-2xl bg-gradient-to-t from-card to-transparent" />
        )}
      </div>
      {(overflows || open) && (
        <button
          type="button"
          onClick={() => setOpen((v) => !v)}
          aria-expanded={open}
          aria-controls={bodyId}
          className="flex min-h-11 items-center gap-1 self-center rounded-lg px-2 text-sm font-medium text-muted-foreground hover:text-foreground"
        >
          {open ? "접기" : "전체 보기"}
          <ChevronDown className={cn("size-4 transition", open && "rotate-180")} />
        </button>
      )}
    </section>
  );
}
