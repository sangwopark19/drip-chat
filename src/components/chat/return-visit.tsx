"use client";

import { useEffect, useState, useSyncExternalStore, useTransition } from "react";
import Link from "next/link";
import { Bookmark, Check, Mail, ThumbsDown, ThumbsUp } from "lucide-react";
import { toast } from "sonner";
import { saveResumeHint } from "@/app/(main)/chats/actions";
import { Button } from "@/components/ui/button";
import { loadReturnVisit, requestReturnMail, saveTalkOpinion, withdrawReturnMail } from "@/lib/actions/return-visit";
import { trackEvent } from "@/lib/analytics/track";
import type { RoomBalance } from "@/lib/chat/room-wallet";
import { clockLabel, RETURN_MAIL_HOUR, TALK_REASONS, untilLabel, type ReturnMailState, type TalkAnswer } from "@/lib/return-visit";
import { cn } from "@/lib/utils";

const subscribeSecond = (change: () => void) => {
  const timer = setInterval(change, 1000);
  return () => clearInterval(timer);
};
const thisSecond = () => Math.floor(Date.now() / 1000);
// 지금 바로 이어갈 방법은 충전뿐이라 강조색은 충전 버튼에만 둔다.
const buttonClass = "h-auto min-h-12 w-full whitespace-normal break-keep rounded-xl py-2 text-sm font-semibold";
const doneClass = "flex min-h-12 items-center gap-2 rounded-xl bg-muted/60 pl-4 pr-1.5 text-sm font-medium";

type Visit = { mail: ReturnMailState; rated: boolean };

/** 메일 신청 상태와 오늘 의견을 남겼는지. 무료 답변을 다 쓴 카드에서만 읽는다. */
export function useReturnVisit(enabled: boolean) {
  const [visit, setVisit] = useState<Visit | null>(null);
  useEffect(() => {
    if (!enabled) return;
    let active = true;
    void loadReturnVisit().catch(() => null).then(result => {
      if (active) setVisit(result?.ok ? result.data : { mail: "off", rated: true });
    });
    return () => { active = false; };
  }, [enabled]);
  return visit;
}

/** 다음 무료 답변까지 남은 시간. 오늘 무료 답변을 다 쓴 카드의 제목을 대신한다. */
export function NextFree({ wallet }: { wallet: RoomBalance }) {
  // 서버와 첫 화면에는 시각이 없다. 0초로 읽히지 않게 자리만 비워 둔다.
  const second = useSyncExternalStore(subscribeSecond, thisSecond, () => 0);
  const left = Math.max(0, wallet.nextDayAt - second * 1000);
  return (
    <div className="pt-1 text-center">
      <p role="status" className="text-[13px] font-medium text-muted-foreground">
        <span className="sr-only">오늘은 다 썼어요. </span>
        {wallet.freeReply ? "다음 무료 답변까지" : "다음 출석까지"}
      </p>
      <p aria-hidden className={cn("text-[2.75rem] leading-[1.15] font-bold tracking-tight tabular-nums", !second && "invisible")}>{clockLabel(second && left)}</p>
      {second > 0 && <p className="sr-only">{untilLabel(left)}</p>}
    </div>
  );
}

/** 다시 오게 하는 버튼 하나. 메일을 보낼 수 있으면 메일 신청, 아니면 홈 고정이다. */
export function ReturnAction({ roomId, pinned, visit }: { roomId: string; pinned: boolean; visit: Visit }) {
  const [mail, setMail] = useState(visit.mail);
  const [saved, setSaved] = useState(false);
  const [pending, start] = useTransition();

  const pin = () => start(async () => {
    const result = await saveResumeHint(roomId, "continue").catch(() => null);
    if (!result?.ok) return void toast.error(result?.error ?? "고정하지 못했어요. 다시 시도해 주세요.");
    trackEvent("return_pin");
    setSaved(true);
  });
  const changeMail = (ask: boolean) => start(async () => {
    const result = await (ask ? requestReturnMail(mail === "consent") : withdrawReturnMail()).catch(() => null);
    if (!result?.ok) return void toast.error(result?.error ?? "저장하지 못했어요. 다시 시도해 주세요.");
    trackEvent("return_mail", { asked: ask });
    setMail(result.data);
  });

  if (mail === "asked") return (
    <div className={doneClass} data-track-mask>
      <Check className="size-4 shrink-0 text-primary" aria-hidden />
      <span role="status">내일 저녁 {RETURN_MAIL_HOUR - 12}시에 보낼게요</span>
      <button type="button" className="ml-auto min-h-10 px-2.5 text-xs font-medium text-muted-foreground disabled:opacity-50"
        aria-label="메일 알림 취소" disabled={pending} onClick={() => changeMail(false)}>취소</button>
    </div>
  );
  if (mail === "off") {
    if (pinned) return null;
    return saved
      ? <p role="status" className={doneClass}><Check className="size-4 shrink-0 text-primary" aria-hidden />홈 맨 앞에 있어요</p>
      : <Button type="button" variant="outline" className={buttonClass} disabled={pending} onClick={pin}><Bookmark aria-hidden />홈 맨 앞에 두기</Button>;
  }
  return (
    <div className="grid gap-1" data-track-mask>
      <Button type="button" variant="outline" className={buttonClass} disabled={pending} onClick={() => changeMail(true)}>
        <Mail aria-hidden />내일 저녁 {RETURN_MAIL_HOUR - 12}시에 알림 메일 받기
      </Button>
      {/* 광고성 정보는 누르기 전에 동의 내용을 알려야 해 이 한 줄은 지우지 않는다. */}
      {mail === "consent" && (
        <p className="text-center text-[11px] text-muted-foreground">
          누르면 이벤트·혜택 정보 수신(선택)에 동의해요{" "}
          <Link href="/policy/marketing" target="_blank" rel="noreferrer" className="inline-block py-1 underline underline-offset-2">전문</Link>
        </p>
      )}
    </div>
  );
}

/** 오늘 대화가 어땠는지 하루 한 번. 고른 항목의 횟수만 센다. */
export function TalkOpinion({ roomId }: { roomId: string }) {
  const [stage, setStage] = useState<"ask" | "why" | "done">("ask");
  const rate = (answer: TalkAnswer) => {
    setStage(answer === "bad" ? "why" : "done");
    void saveTalkOpinion(roomId, answer).catch(() => null);
  };

  if (stage === "done") return <p role="status" className="flex min-h-10 items-center justify-center text-xs text-muted-foreground">고마워요</p>;
  if (stage === "why") return (
    <div data-track-mask className="flex flex-wrap justify-center gap-1.5 pt-1" role="group" aria-label="아쉬운 점">
      {TALK_REASONS.map(reason => (
        <button type="button" key={reason.value} onClick={() => rate(`bad:${reason.value}`)}
          className="min-h-10 rounded-full border px-3 text-xs font-medium hover:bg-accent">{reason.label}</button>
      ))}
    </div>
  );
  const thumb = "grid size-10 place-items-center rounded-full text-muted-foreground hover:bg-accent hover:text-foreground";
  return (
    <div data-track-mask className="flex items-center justify-center text-xs text-muted-foreground" role="group" aria-label="오늘 대화 의견">
      <span className="mr-1.5">오늘 대화</span>
      <button type="button" className={thumb} aria-label="좋았어요" onClick={() => rate("good")}><ThumbsUp className="size-4" aria-hidden /></button>
      <button type="button" className={thumb} aria-label="아쉬웠어요" onClick={() => rate("bad")}><ThumbsDown className="size-4" aria-hidden /></button>
    </div>
  );
}
