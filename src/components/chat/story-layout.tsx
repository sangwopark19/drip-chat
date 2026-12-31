"use client";

import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { CoverArt } from "@/components/character/cover-art";
import { cn } from "@/lib/utils";
import { STORY_LINK, STORY_TEXT } from "./story";

/*
 * 대화 화면의 틀. 체험방(guest-chat.tsx)과 회원 대화방(chat-view.tsx)이 함께 써서 가입 전후의 화면이 같다.
 * 머리 한 줄, 1024px부터 왼쪽에 붙는 표지, 첫 화면의 그림과 첫 대사, 아랫단의 안내 한 줄과 입력창 자리를 정한다.
 */

/** 1024px부터 왼쪽 표지(300px) 옆에 대화를 두고, 그보다 좁으면 대화 폭만 쓴다 */
export const COLUMNS = "mx-auto w-full max-w-chat lg:max-w-[73rem] lg:px-[var(--catalog-gutter)]";
/** 첫 화면의 칸. 태블릿에서도 그림이 화면 끝까지 닿게 폭을 풀고, 글은 StoryOpening이 COLUMNS와 같은 자리에 맞춘다 */
export const COLUMNS_FIRST = "mx-auto h-full w-full lg:h-auto lg:max-w-[73rem] lg:px-[var(--catalog-gutter)]";
/** 위아래로 넘기는 칸. 본문과 아랫단의 스크롤 막대 자리를 똑같이 비워 두 칸의 왼쪽·오른쪽 끝을 맞춘다 */
export const SCROLL = "overflow-y-auto overscroll-contain lg:[scrollbar-gutter:stable_both-edges]";
/** 표지 옆에 맞춘 칸 (아랫단, 위에 고정한 상태창) */
export const BESIDE_ART = "lg:max-w-chat lg:ml-[calc(300px+var(--catalog-gutter))]";
/** 대화가 놓이는 칸 */
export const TALK = "flex min-w-0 flex-col gap-5 px-[var(--catalog-gutter)] pt-5 pb-6 break-words lg:max-w-chat lg:flex-1 lg:px-0 lg:pt-7";
/** 12px 안내 줄 속 링크. 줄 높이는 32px이고 누름 자리는 위아래로 넓혀 44px이다 */
export const QUIET_LINK = "relative inline-flex min-h-8 items-center underline underline-offset-2 after:absolute after:inset-x-0 after:-inset-y-1.5";
/** 안내 줄의 글자 버튼. 보이는 줄은 32px이고 누름 자리는 위아래로 넓혀 44px이다 */
export const LINE_BUTTON = "relative inline-flex min-h-8 shrink-0 items-center gap-1 rounded-md text-label text-muted-foreground after:absolute after:-inset-x-1.5 after:-inset-y-1.5 hover:text-foreground disabled:opacity-50 aria-expanded:text-foreground";
/** 입력창 위의 12px 안내 한 줄 */
export const QUIET_LINE = "flex min-h-5 items-center justify-between gap-3 pb-1.5 text-label text-subtle";
/** 화면 맨 위의 한 줄: 뒤로, 얼굴, 이름 */
export const STORY_BAR = "flex h-14 shrink-0 items-center gap-2.5 border-b px-1.5 box-content pt-[env(safe-area-inset-top)] sm:px-3 [@container(height<26rem)]:h-11";
export const BAR_BUTTON = "grid size-11 shrink-0 place-items-center rounded-full hover:bg-muted";
/** 높이가 낮은 화면에서 추천 답장 줄을 좁힌다 */
export const REPLIES_FIT = "mb-2 [@container(height<38rem)]:mb-1.5 [@container(height<38rem)]:gap-1 [@container(height<38rem)]:[&_button]:py-1.5";

/** 1024px부터 대화 왼쪽에 붙는 표지 */
export function StoryCover({ src, className }: { src: string | null; className?: string }) {
  return (
    <aside aria-hidden className={cn("relative mt-7 hidden aspect-[3/4] w-[300px] shrink-0 self-start overflow-hidden rounded-card lg:sticky lg:top-7 lg:block", className)}>
      <CoverArt src={src} />
    </aside>
  );
}

/**
 * 첫 화면의 그림과 첫 대사. 그림이 남는 높이를 채우고 상황과 첫 대사가 아랫단에 겹친다.
 * 글이 놓이는 자리는 바탕을 거의 불투명하게 깔아, 그림에 박힌 글자가 글 뒤로 비치지 않게 한다.
 * 높이가 모자라면 상황 글부터 접고 그림과 첫 대사를 남긴다. 1024px부터는 표지가 왼쪽에 따로 있어 글만 둔다.
 * 여기에 다 싣지 못한 것이 있거나(more) 첫 대사가 잘렸으면 '장면 읽기'를 둔다. 상황 글이 없는 장면도 마찬가지다.
 */
export function StoryOpening({ art, scene, line, onRead, more, onPoint, short, tight }: {
  art: string | null;
  /** 상황 글 */
  scene: string;
  /** 첫 대사 말풍선 */
  line: ReactNode;
  /** 장면 전체를 펼친다 */
  onRead?: () => void;
  /** 이 화면에 다 싣지 못한 것이 있다 (상황 글의 나머지, 플레이 가이드, 둘째 말풍선) */
  more?: boolean;
  /** 그림이나 대사를 눌렀을 때 */
  onPoint: () => void;
  short?: boolean;
  /** 아래에 충전 안내가 함께 있다. 1024px보다 좁으면 높이가 모자랄 때처럼 상황 글을 접는다 */
  tight?: boolean;
}) {
  const box = useRef<HTMLDivElement>(null);
  const [clipped, setClipped] = useState(false);
  /** 첫 말풍선 안에서 줄 수를 줄인 글(StoryReply의 data-clamp)이 실제로 잘렸다 */
  const [clamped, setClamped] = useState(false);
  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    const measure = () => {
      setClipped(el.scrollHeight - el.clientHeight > 4);
      setClamped([...el.querySelectorAll("[data-clamp]")].some(p => p.scrollHeight - p.clientHeight > 4));
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  return (
    <div onClick={onPoint} className="relative flex h-full min-h-40 flex-col justify-end overflow-hidden [container-type:size] lg:h-auto lg:min-h-0 lg:overflow-visible lg:[container-type:normal]">
      <div className="lg:hidden">
        <CoverArt src={art} priority mobileOnly className={short ? "object-[50%_15%]" : "object-[50%_8%]"} />
      </div>
      <div className={cn("relative flex max-h-full min-h-0 flex-col gap-3.5 px-[calc(var(--catalog-gutter)+max(0px,(100%-var(--container-chat))/2))] pt-[max(7.375rem,36cqh)] pb-3.5",
        "bg-[linear-gradient(to_bottom,transparent,color-mix(in_srgb,var(--background)_96%,transparent)_max(6rem,30cqh),var(--background)_max(7.25rem,35cqh))]",
        "[@container(height<380px)]:gap-2 [@container(height<380px)]:pt-[max(4rem,30cqh)] [@container(height<380px)]:bg-[linear-gradient(to_bottom,transparent,color-mix(in_srgb,var(--background)_96%,transparent)_max(3rem,25cqh),var(--background)_max(3.875rem,29cqh))]",
        "lg:max-h-none lg:bg-none! lg:px-0 lg:pt-7!")}>
        {scene && (short
          ? <p className="shrink-0 font-semibold break-keep [@container(height<200px)]:hidden">{scene}</p>
          : <p className={cn(STORY_TEXT, "line-clamp-2 shrink-0 leading-[1.7] text-foreground/85 lg:text-muted-foreground", onRead && "-mb-3.5 [@container(height<380px)]:hidden", tight && "max-lg:hidden")}>{scene}</p>)}
        <div className="relative flex min-h-0 flex-col">
          {(onRead && (more || clipped || clamped)) && (
            <button type="button" onClick={e => { e.stopPropagation(); onRead(); }}
              className={cn(STORY_LINK, "shrink-0 self-start",
                // 상황 글을 접은 낮은 화면에서는 이름표 오른쪽에 남긴다.
                "[@container(height<380px)]:absolute [@container(height<380px)]:-top-2 [@container(height<380px)]:right-0 [@container(height<380px)]:z-10 [@container(height<380px)]:pl-3",
                tight && "max-lg:absolute max-lg:-top-2 max-lg:right-0 max-lg:z-10 max-lg:pl-3")}>
              장면 읽기
            </button>
          )}
          <div ref={box} className={cn("min-h-0 overflow-hidden", clipped && "[mask-image:linear-gradient(to_bottom,black_calc(100%-2rem),transparent)] [@container(height<220px)]:[mask-image:linear-gradient(to_bottom,black_calc(100%-0.75rem),transparent)]")}>{line}</div>
        </div>
      </div>
    </div>
  );
}

/** 첫 화면의 그림이나 대사를 누르면 다음에 할 일(추천 답장, 없으면 입력창)을 눈에 띄게 한다. 움직임은 쓰지 않는다. */
export function pointAt(choices: HTMLElement | null, input: HTMLElement | null) {
  const targets = [...choices?.querySelectorAll("button") ?? []];
  if (!targets.length) return input?.focus();
  targets.forEach((el, i) => el.animate([{ offset: 0.35, boxShadow: "0 0 0 3px color-mix(in srgb, var(--primary) 55%, transparent)", borderColor: "var(--primary)" }], { duration: 800, delay: i * 110 }));
}
