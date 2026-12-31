"use client";

import { useEffect, useRef, useState } from "react";
import { ChatSkeleton } from "@/components/chat/chat-skeleton";
import { Button } from "@/components/ui/button";
import { trackEvent } from "@/lib/analytics/track";
import { reportAdConversion } from "@/lib/ads/pixels";
import { adultCheckPath } from "@/lib/adult-entry";
import type { AdScene } from "@/lib/guest/scenes";
import { withJosa } from "@/lib/josa";
import { joinTrial } from "./actions";

const issues = {
  expired: "체험이 만료됐거나 이미 다른 계정에 저장된 대화예요.",
  blocked: "지금은 이 작품과 대화할 수 없어요.",
  busy: "아직 답변을 만들고 있어요. 잠시 후 다시 시도해 주세요.",
  network: "연결이 끊겼어요. 다시 시도해 주세요.",
  limited: "시도 횟수를 초과했어요. 10분 뒤에 다시 시도해 주세요.",
  confirm: "다른 브라우저에서 나누던 대화를 지금 로그인한 계정에 저장할까요?",
  code: "대화를 자동으로 잇지 못했어요. 처음 대화한 화면에서 ‘대화가 안 이어지나요?’를 누르면 나오는 8자리 번호를 입력해 주세요.",
  incorrect: "번호가 맞지 않아요. 처음 대화한 브라우저에서 다시 확인해 주세요.",
};

/** verify면 대화를 저장한 뒤 성인 인증 화면을 먼저 연다. */
export function JoinRoom(props: ({ id: string } | { scene: AdScene }) & { work?: { id: string; name: string }; verify?: boolean }) {
  const { work, verify } = props;
  const [issue, setIssue] = useState<keyof typeof issues>();
  const pending = useRef(false);
  const auto = useRef<HTMLFormElement>(null);
  const needsCode = issue === "code" || issue === "incorrect";
  async function enter(code?: string, confirmed?: boolean) {
    if (pending.current) return;
    pending.current = true;
    const transfer = "id" in props;
    if (transfer && !code && !confirmed) trackEvent("guest_join_start");

    try {
      const result = await joinTrial("id" in props ? { id: props.id, code, confirmed, measure: !!window.__dripAnalytics?.visit?.() } : { scene: props.scene });
      if ("error" in result) {
        pending.current = false;
        if (transfer && result.error !== "confirm") trackEvent("guest_join_error", { reason: result.error });
        setIssue(result.error);
        return;
      }
      if (transfer) trackEvent(code ? "guest_join_code" : "carried" in result && result.carried ? "guest_join_pass" : "guest_join_auto", { membership: result.membership ?? "reentry" });
      if (result.first) reportAdConversion("first_chat");
      const room = "/chat/" + result.roomId;
      window.location.replace(verify ? adultCheckPath(room) : room);
    } catch {
      pending.current = false;
      if (transfer) trackEvent("guest_join_error", { reason: "network" });
      setIssue("network");
    }
  }
  useEffect(() => { auto.current?.requestSubmit(); }, []);
  if (!issue) return (
    <div data-track-mask>
      <h1 className="sr-only">{work ? withJosa(work.name, "과") + " 대화하기" : "대화 이어가기"}</h1>
      <p role="status" className="sr-only">대화방을 열고 있어요.</p>
      <form hidden ref={auto} onSubmit={e => { e.preventDefault(); void enter(); }} />
      <ChatSkeleton />
    </div>
  );
  return (
    <section className="m-auto flex w-full max-w-sm flex-col gap-4 p-6 text-center" data-track-mask>
      <h1 className="text-title">{needsCode ? "다른 브라우저에서 대화 이어가기" : work ? withJosa(work.name, "과") + " 대화하기" : "대화 이어가기"}</h1>
      <p role="status" className="break-keep text-sm text-muted-foreground">{issues[issue]}</p>
      {needsCode && (
        <form className="grid gap-3" onSubmit={e => { e.preventDefault(); void enter(String(new FormData(e.currentTarget).get("code"))); }}>
          <input className="h-12 rounded-card border text-center tracking-widest" inputMode="numeric" autoComplete="off"
            pattern="[0-9]{8}" required maxLength={8} aria-label="이어가기 번호" name="code" placeholder="8자리 번호 붙여넣기" />
          <Button size="cta">대화 이어가기</Button>
        </form>
      )}
      {issue === "confirm" && <Button size="cta" onClick={() => void enter(undefined, true)}>이 계정에서 이어가기</Button>}
      {(issue === "busy" || issue === "network") && <Button size="cta" onClick={() => void enter()}>다시 시도</Button>}
      <a className="inline-flex min-h-11 items-center self-center px-3 text-sm underline" href={work ? "/character/" + work.id : "/"}>{work ? "작품 상세 보기" : "홈으로"}</a>
    </section>
  );
}
