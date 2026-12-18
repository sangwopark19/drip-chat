"use client";

import { createContext, use, useId, useLayoutEffect, useRef, useState } from "react";
import { useFormStatus } from "react-dom";
import Link from "next/link";
import { Check, ChevronDown, MessageCircle, Plus, UserRound } from "lucide-react";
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
};

const StartContext = createContext<StartState | null>(null);

function useStart() {
  const state = use(StartContext);
  if (!state) throw new Error("StartChatProvider 안에서만 쓸 수 있어요");
  return state;
}

/** 처음 고를 시작 설정: 가장 최근에 대화한 방의 시작 설정, 없으면 첫 번째 */
export function StartChatProvider({
  initialIndex,
  roomIndexes,
  children,
}: {
  initialIndex: number;
  roomIndexes: readonly number[];
  children: React.ReactNode;
}) {
  const [index, setIndex] = useState(initialIndex);
  return <StartContext value={{ index, setIndex, roomIndexes }}>{children}</StartContext>;
}

/** 시작 설정 카드. 둘 이상이면 고를 수 있고, 하나면 그 설정의 요약만 보여 준다 */
export function ScenarioPicker({ cards, personaHint, compact, reader }: { reader?: Reader; cards: ScenarioCardData[]; compact?: boolean; personaHint?: "male" | "female" | null }) {
  const { index, setIndex, roomIndexes } = useStart();
  const headingId = useId();
  const listRef = useRef<HTMLDivElement>(null);
  const many = cards.length > 1;

  // 모바일은 카드가 가로로 흐른다. 처음 고른 카드(최근 대화한 설정)가 가려져 있으면 그 카드까지 가로로만 밀어 둔다.
  // (페이지 세로 위치는 건드리지 않는다)
  const [initialIndex] = useState(index);
  useLayoutEffect(() => {
    const list = listRef.current;
    const card = list?.children[initialIndex] as HTMLElement | undefined;
    if (!list || !card || initialIndex === 0 || list.scrollWidth <= list.clientWidth) return;
    const padding = Number.parseFloat(getComputedStyle(list).scrollPaddingLeft) || 0;
    list.scrollLeft += card.getBoundingClientRect().left - list.getBoundingClientRect().left - padding;
  }, [initialIndex]);

  return (
    <section className="flex min-w-0 flex-col gap-3" aria-labelledby={headingId}>
      <h2 id={headingId} className="flex items-center gap-1.5 text-base font-bold tracking-tight">
        시작 설정
        {many && <span className="text-sm font-medium tabular-nums text-muted-foreground">{cards.length}</span>}
      </h2>
      <div
        ref={listRef}
        role={many ? "radiogroup" : undefined}
        aria-labelledby={many ? headingId : undefined}
        className={cn(
          "-mx-4 flex snap-x gap-2.5 overflow-x-auto scroll-px-4 px-4 pb-1 scrollbar-none sm:-mx-6 sm:scroll-px-6 sm:px-6",
          compact ? "sm:-mx-4 sm:scroll-px-4 sm:px-4" : "lg:mx-0 lg:grid lg:overflow-visible lg:px-0 lg:pb-0",
          cards.length === 2 ? "lg:grid-cols-2" : cards.length >= 3 ? "lg:grid-cols-3" : "lg:grid-cols-1",
        )}
      >
        {cards.map((card, i) => (
          <ScenarioCard
            key={card.id}
            card={card}
            selected={i === index}
            ongoing={roomIndexes.includes(i)}
            onSelect={many ? () => setIndex(i) : undefined}
            compact={compact}
            fill={!many}
          />
        ))}
      </div>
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

function ScenarioCard({
  card,
  selected,
  ongoing,
  onSelect,
  fill,
  compact,
}: {
  card: ScenarioCardData;
  selected: boolean;
  /** 이 시작 설정으로 나눈 대화가 있다 */
  ongoing: boolean;
  onSelect?: () => void;
  /** 하나뿐이라 줄 전체를 쓴다 */
  fill: boolean;
  compact?: boolean;
}) {
  const body = (
    <>
      <span className="flex min-w-0 items-center gap-1.5">
        <span className={cn("truncate text-sm font-bold", onSelect && selected && "text-primary")}>{card.title}</span>
        {ongoing && <span className="shrink-0 rounded bg-accent px-1.5 py-0.5 text-[10px] font-semibold text-accent-foreground">대화 중</span>}
        {onSelect && (
          <span
            aria-hidden
            className={cn(
              "ml-auto flex size-[18px] shrink-0 items-center justify-center rounded-full border",
              selected ? "border-primary bg-primary text-primary-foreground" : "border-border bg-background",
            )}
          >
            {selected && <Check className="size-3" strokeWidth={3} />}
          </span>
        )}
      </span>
      {card.meta && <span className="truncate text-[11px] text-muted-foreground">{card.meta}</span>}
      {card.preview && <span className="line-clamp-2 text-xs leading-relaxed text-foreground/75">{card.preview}</span>}
    </>
  );
  const base = cn("flex min-w-0 shrink-0 snap-start flex-col gap-1 rounded-2xl border p-3.5 text-left", !compact && "lg:w-auto");
  if (!onSelect) return <div className={cn(base, "border-border/70 bg-card", fill ? "w-full" : "w-[78%] sm:w-[240px]")}>{body}</div>;
  return (
    <button
      type="button"
      role="radio"
      aria-checked={selected}
      onClick={onSelect}
      className={cn(
        base,
        "w-[78%] transition sm:w-[240px]",
        selected ? "border-primary/60 bg-primary/[0.05] ring-1 ring-primary/40" : "border-border/70 bg-card hover:border-border hover:bg-accent/40",
      )}
    >
      {body}
    </button>
  );
}

function SubmitButton({ children, primary }: { children: React.ReactNode; primary?: boolean }) {
  const { pending } = useFormStatus();
  return (
    <Button
      type="submit"
      disabled={pending}
      variant={primary ? "default" : "outline"}
      className={
        primary
          ? "bg-brand h-12 w-full rounded-xl text-base font-semibold text-white shadow-md shadow-primary/20"
          : "h-12 rounded-xl bg-background px-3.5"
      }
    >
      {children}
    </Button>
  );
}

function StartForm({ characterId, index, scenarioId, newRoom, className, children }: {
  characterId: string;
  index: number;
  scenarioId: string;
  newRoom?: boolean;
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <form action={startChat} className={className}>
      <input type="hidden" name="characterId" value={characterId} />
      <input type="hidden" name="scenarioIndex" value={index} />
      <input type="hidden" name="scenarioId" value={scenarioId} />
      {newRoom && <input type="hidden" name="newRoom" value="1" />}
      {children}
    </form>
  );
}

/**
 * 찜 + 대화 버튼 줄. 고른 시작 설정으로 나눈 대화가 있으면 그 방으로 이어 가고(새로 시작도 함께 보여 준다),
 * 없으면 그 설정으로 새 대화를 연다. 자리(모바일 하단 고정 등)는 놓는 쪽이 className으로 정한다.
 */
export function StartActions({
  characterId,
  scenarioIds,
  likeButton,
  className,
}: {
  characterId: string;
  scenarioIds: string[];
  likeButton: React.ReactNode;
  className?: string;
}) {
  const { index, roomIndexes } = useStart();
  const scenarioId = scenarioIds[index] ?? "";
  const ongoing = roomIndexes.includes(index);
  return (
    <div className={cn("flex gap-2", className)}>
      {likeButton}
      {ongoing && (
        <StartForm characterId={characterId} index={index} scenarioId={scenarioId} newRoom>
          <SubmitButton>
            <Plus className="size-4" /> 새로 시작
          </SubmitButton>
        </StartForm>
      )}
      <StartForm characterId={characterId} index={index} scenarioId={scenarioId} className="flex min-w-0 flex-1">
        <SubmitButton primary>
          <MessageCircle className="size-5" /> {ongoing ? "이어서 대화하기" : "대화 시작하기"}
        </SubmitButton>
      </StartForm>
    </div>
  );
}

/** 접어 둘 때 보여 줄 높이 */
const SCENE_COLLAPSED = "max-h-[18rem]";

/** 고른 시작 설정의 첫 장면 전체 (날짜·장소, 첫 상황, 첫 대사, 플레이 가이드). 길면 접어 두고 「전체 보기」로 펼친다 */
export function ScenarioScene({ scenarios, className }: { scenarios: ReturnType<typeof publicScene>[]; className?: string }) {
  const { index } = useStart();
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
    <section className={cn("flex flex-col gap-3", className)} aria-label="첫 장면">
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
