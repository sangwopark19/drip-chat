"use client";

import Link from "next/link";
import { useId, useLayoutEffect, useRef, useState } from "react";
import { useFormStatus } from "react-dom";
import { UserRound } from "lucide-react";
import { STORY_LINK, StoryReplies, StoryReply, StoryScene, type StoryChoice } from "@/components/chat/story";
import { Chip, ChipRow } from "@/components/ui/chip";
import { storyPieces } from "@/lib/chat-story";
import { FREE_DAILY_LIMIT, POINT_NAME } from "@/lib/config";
import type { publicScene } from "@/lib/opening-scene";
import { cn } from "@/lib/utils";
import { RecommendedPersonas, type Reader } from "./recommended-personas";
import { StartForm, useStart, type StartTrial } from "./start-chat-panel";

/** 서버에서 만든 시작 설정 하나. replies의 번호는 저장된 추천 답장의 원래 번호다 */
export type FirstSceneData = {
  id: string;
  title: string;
  scene: ReturnType<typeof publicScene>;
  replies: StoryChoice[];
  recommendedPersonas?: { name: string; description: string }[];
};

function Pick({ items }: { items: StoryChoice[] }) {
  const { pending } = useFormStatus();
  return <StoryReplies submit items={items} disabled={pending} />;
}

function QuietSubmit({ name, children }: { name: string; children: string }) {
  const { pending } = useFormStatus();
  return <button type="submit" name={name} value="1" disabled={pending} className="inline-flex min-h-11 min-w-11 items-center justify-center px-1 font-semibold text-foreground underline underline-offset-4 disabled:opacity-60">{children}</button>;
}

/**
 * 첫 장면: 시작 설정 칩 → 상황(네 줄) → 첫 대사 → 추천 답장.
 * start를 넘기지 않으면 읽기만 한다(편집기 미리보기).
 */
export function FirstScene({ scenes, start, reader, personaHint }: {
  scenes: FirstSceneData[];
  start?: {
    characterId: string;
    member: boolean;
    trial?: StartTrial;
    /** 회원이 답장 하나를 보낼 때 쓰는 크라운. 0이면 무료 모델이다 */
    cost?: number;
  };
  reader?: Reader;
  personaHint?: "male" | "female" | null;
}) {
  const { index, setIndex, roomIndexes } = useStart();
  const [initialIndex] = useState(index);
  const heading = useId();
  const current = scenes[index];
  if (!current) return null;
  const { scene } = current;
  const trial = start?.trial;
  const talking = trial ? Boolean(trial.scene) : roomIndexes.includes(index);
  // 답장을 골라도 바로 보낼 수 없으면(가입이 먼저이거나 하던 대화로 이어지면) 답장을 보이지 않는다.
  const sendable = Boolean(start) && !talking && (start!.member || (trial?.left ?? 0) > 0);
  const replies = !start || sendable ? current.replies : [];
  const meta = [scenes.length === 1 && scene.title, scene.meta].filter(Boolean).join(" · ");
  return (
    <section id="first-scene" aria-labelledby={heading} className="flex min-w-0 scroll-mt-24 flex-col gap-3.5">
      <div className="flex min-w-0 flex-wrap items-baseline gap-x-2.5 gap-y-0.5">
        <h2 id={heading} className="text-title font-bold">첫 장면</h2>
        {meta && <p className="min-w-0 text-sub text-subtle">{meta}</p>}
      </div>
      {scenes.length > 1 && (
        <ChipRow label="시작 설정" className="sm:mx-0 sm:flex-wrap sm:gap-y-0 sm:px-0">
          {scenes.map((s, i) => (
            <Chip key={s.id} selected={i === index} onClick={() => setIndex(i)}>
              <span className="max-w-60 truncate">{s.title}</span>
              {roomIndexes.includes(i) && <span className="text-label font-medium">· 대화 중</span>}
            </Chip>
          ))}
        </ChipRow>
      )}
      <Scene key={current.id} scene={scene} />

      {start && (
        <StartForm characterId={start.characterId} member={start.member} cost={start.cost} className="flex min-w-0 flex-col">
          {!!replies.length && (
            <>
              <div className="flex items-center justify-between gap-3 pb-2 text-label text-subtle">
                <p>답장을 고르면 대화가 시작돼요</p>
                {start.cost !== undefined && <p className="shrink-0">{start.cost ? `1회 ${start.cost.toLocaleString("ko-KR")}${POINT_NAME}` : `하루 ${FREE_DAILY_LIMIT}회 무료`}</p>}
              </div>
              <Pick items={replies} />
            </>
          )}
          {trial ? (
            <p className="flex flex-wrap items-center gap-x-1 text-sub text-muted-foreground">
              {trial.scene && trial.scene !== current.id ? <span>먼저 시작한 장면의 대화로 이어져요 ·</span>
                : !trial.left && <span>무료 답변을 모두 썼어요 ·</span>}
              <span>이미 회원이면</span><QuietSubmit name="login">로그인</QuietSubmit>
            </p>
          ) : talking && (
            <p className="flex flex-wrap items-center gap-x-1 text-sub text-muted-foreground">
              <span>하던 대화는 두고</span><QuietSubmit name="newRoom">새로 시작</QuietSubmit>
            </p>
          )}
        </StartForm>
      )}
      {!start && !!replies.length && <div inert><StoryReplies items={replies} /></div>}

      {!!current.recommendedPersonas?.length && (
        <RecommendedPersonas key={current.id} scene={current.id} items={current.recommendedPersonas}
          reader={initialIndex === index ? reader : reader && { ...reader, resume: undefined }} />
      )}
      {personaHint && (
        <p className="flex items-start gap-2 text-sub text-muted-foreground">
          <UserRound aria-hidden className="mt-1 size-3.5 shrink-0" />
          <span>
            {personaHint === "male" ? "남성" : "여성"} 페르소나를 만들어 두면 대화를 시작할 때 자동으로 골라 드려요.{" "}
            <Link href="/me/personas" className="font-semibold text-primary hover:underline">페르소나 만들기</Link>
          </span>
        </p>
      )}
    </section>
  );
}

/** 상황과 첫 대사. 접으면 상황 네 줄과 첫 말풍선까지, 펼치면 상태창·플레이 가이드까지 모두 읽는다 */
function Scene({ scene }: { scene: FirstSceneData["scene"] }) {
  const [open, setOpen] = useState(false);
  const [clipped, setClipped] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const el = box.current;
    if (!el || open) return;
    const measure = () => setClipped(el.scrollHeight - el.clientHeight > 4);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, [open]);
  const resolveSpeaker = (name: string) => scene.faces.find(face => face.name === name) ?? null;
  const more = storyPieces(scene.opening).length > 1 || Boolean(scene.playGuide) || clipped;
  const toggle = () => setOpen(v => !v);
  return (
    <div className="work-profile-artwork work-intro-text flex min-w-0 flex-col gap-3.5">
      <StoryScene segments={scene.situation} character={scene.first} resolveSpeaker={resolveSpeaker} more={more} open={open} onToggle={toggle} className="-mb-2" />
      {!!scene.opening.length && (
        <div ref={box} className={cn(!open && "max-h-[26rem] overflow-hidden", !open && clipped && "[mask-image:linear-gradient(to_bottom,black_calc(100%-3rem),transparent)]")}>
          <StoryReply brief={!open} source="opening" segments={scene.opening} character={scene.first} resolveSpeaker={resolveSpeaker} />
        </div>
      )}
      {open && scene.playGuide && (
        <div className="rounded-card bg-muted/60 px-4 py-3 text-sub leading-relaxed text-muted-foreground">
          <h3 className="font-bold text-foreground">플레이 가이드</h3>
          <p className="mt-1 whitespace-pre-wrap break-words">{scene.playGuide}</p>
        </div>
      )}
      {!scene.situation.length && (more || open) && (
        <button type="button" aria-expanded={open} onClick={toggle} className={cn(STORY_LINK, "self-start")}>{open ? "접기" : "더 읽기"}</button>
      )}
    </div>
  );
}
