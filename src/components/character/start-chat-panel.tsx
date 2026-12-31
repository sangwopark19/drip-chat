"use client";

import { createContext, use, useState, type FormEvent, type ReactNode } from "react";
import { useFormStatus } from "react-dom";
import { useRouter } from "next/navigation";
import { ChevronLeft, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { startChat } from "@/app/(main)/chat/actions";
import { trackEvent } from "@/lib/analytics/track";
import { dropPickedReply, putPickedReply } from "@/lib/chat/picked-reply";
import { cn } from "@/lib/utils";

/*
 * 작품 상세에서 대화를 시작하는 부분. 고른 시작 설정을 떨어진 세 곳이 함께 쓴다:
 * 대화 버튼(StartActions), 첫 장면의 칩·지문·추천 답장(first-scene.tsx), 공유(scene-share.tsx).
 * 서버 컴포넌트 사이사이에 놓이므로 고른 번호는 StartChatProvider의 컨텍스트로 나눈다.
 *
 * 추천 답장으로 시작하면 누른 순간에만 답장 번호를 이 탭에 적어 두고(lib/chat/picked-reply.ts) 대화방이 한 번 읽어 보낸다.
 * 주소에는 아무 표시도 남기지 않으므로 링크를 여는 것만으로 전송되지 않는다.
 */

type StartState = {
  index: number;
  setIndex: (index: number) => void;
  /** 이어 갈 대화가 있는 시작 설정 번호. 아직 말을 건네지 않은 빈 방은 넣지 않는다 */
  roomIndexes: readonly number[];
  sceneId?: string;
  selectScene: (id: string) => void;
  /** 초대 코드를 함께 담을 작품 (받는 사람이 직접 고른다) */
  invite?: string;
  setInvite: (work?: string) => void;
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
  children: ReactNode;
}) {
  const [index, setIndex] = useState(initialIndex);
  const [invite, setInvite] = useState<string>();
  function selectScene(id: string) {
    const next = sceneIds?.indexOf(id) ?? -1;
    if (next >= 0) setIndex(next);
  }
  return <StartContext value={{ index, setIndex, selectScene, roomIndexes, sceneId: sceneIds?.[index], invite, setInvite }}>{children}</StartContext>;
}

/** 공개 장면만 URL에 넣고, 댓글로 가거나 정렬을 바꿔도 선택한 시작점은 유지한다. */
export function useWorkPath(characterId: string, comments = false) {
  const { sceneId } = useStart();
  const query = new URLSearchParams();
  if (comments) query.set("tab", "comments");
  if (sceneId) query.set("scene", sceneId);
  return `/character/${characterId}${query.size ? "?" + query.toString() : ""}`;
}

export function BackToWorks({ className }: { className?: string }) {
  const router = useRouter();
  return (
    <Button type="button" variant="ghost" size="icon-lg" aria-label="뒤로 가기" className={className}
      onClick={() => window.history.length > 1 ? router.back() : router.replace("/")}>
      <ChevronLeft />
    </Button>
  );
}

/** 비회원이 가입 없이 대화할 수 있는 작품에서 남은 무료 답변과 하던 대화의 장면 */
export type StartTrial = { left: number; scene?: string };

/** 고른 시작 설정으로 대화방을 여는 폼. 하나의 폼 안 버튼은 제출하는 동안 함께 잠근다 */
export function StartForm({ characterId, member, cost, className, children }: {
  characterId: string;
  member: boolean;
  /** 추천 답장 옆에 보여 준 1회 값 (회원) */
  cost?: number;
  className?: string;
  children: ReactNode;
}) {
  const { index, sceneId, invite } = useStart();
  function onSubmit(event: FormEvent<HTMLFormElement>) {
    const { submitter } = event.nativeEvent as SubmitEvent;
    const reply = submitter instanceof HTMLElement ? submitter.dataset.reply : undefined;
    if (reply === undefined || !sceneId) return dropPickedReply();
    putPickedReply({ work: characterId, scene: sceneId, index: Number(reply), cost });
    trackEvent("scene_reply_start", { option: Number(reply) + 1, member });
  }
  return (
    <form action={startChat} onSubmit={onSubmit} className={className}>
      <input type="hidden" name="characterId" value={characterId} />
      <input type="hidden" name="scenarioIndex" value={index} />
      <input type="hidden" name="scenarioId" value={sceneId ?? ""} />
      {invite && <input type="hidden" name="inviteWork" value={invite} />}
      {children}
    </form>
  );
}

function StartButton({ children }: { children: ReactNode }) {
  const { pending } = useFormStatus();
  return (
    <Button type="submit" size="cta" disabled={pending} className="min-h-[3.375rem] w-full px-3 text-base">
      {pending && <Loader2 className="size-4 motion-safe:animate-spin" aria-hidden />}
      <span>{children}</span>
    </Button>
  );
}

/** 찜과 대화 버튼 하나. 휴대폰에서는 화면 바닥에 붙는다 */
export function StartActions({ characterId, member, trial, like, className }: {
  characterId: string;
  member: boolean;
  trial?: StartTrial;
  like: ReactNode;
  className?: string;
}) {
  const { index, roomIndexes } = useStart();
  const talking = trial ? Boolean(trial.scene) : roomIndexes.includes(index);
  return (
    <div className={cn("flex items-center gap-2.5", className)}>
      {like}
      <StartForm characterId={characterId} member={member} className="min-w-0 flex-1">
        <StartButton>
          {talking ? "이어서 대화하기" : !trial ? "대화 시작하기" : trial.left > 0 ? "가입 없이 대화하기" : "가입하고 대화 시작하기"}
          {!!trial?.left && <span className="ml-1.5 text-sub font-semibold whitespace-nowrap">· 무료 {trial.left}회</span>}
        </StartButton>
      </StartForm>
    </div>
  );
}

/** 친구가 보낸 장면 링크로 들어왔을 때 초대 코드를 담을지 고른다 */
export function InviteChoice({ work }: { work: { id: string; name: string } }) {
  const { invite, setInvite } = useStart();
  return (
    <label className="flex min-h-11 w-fit cursor-pointer items-center gap-2 text-sub" data-track-mask>
      <input type="checkbox" className="size-4 shrink-0 accent-primary" checked={invite === work.id}
        onChange={e => setInvite(e.target.checked ? work.id : undefined)} />
      {work.name}님의 초대 코드 담기 · 대화방에서 등록 선택
    </label>
  );
}
