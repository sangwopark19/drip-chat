"use client";

import { useEffect, useRef, useState } from "react";
import { Loader2, SendHorizontal } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { trackEvent } from "@/lib/analytics/track";
import { FORTUNE_CHARACTERS } from "@/lib/fortune/characters";
import { fortuneLimits, QUESTION_MAX, type FortuneKind } from "@/lib/fortune/shared";
import { JoinLinks } from "./save-saju";
import { Speech } from "./speech";

/** 이어 묻기의 상태. pass는 답을 받을 때마다 새것으로 바뀐다 */
export type ChatThread = { pass: string; used: number; turns: { q: string; a: string }[] };
type Reply = { answer?: string; used?: number; pass?: string; error?: string; code?: "limit" };

async function ask(pass: string, question: string): Promise<Reply> {
  try {
    const res = await fetch("/api/fortune/chat", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ pass, question }) });
    return (await res.json()) as Reply;
  } catch {
    return { error: "연결이 끊겼어요. 다시 보내 주세요." };
  }
}

function useAsk(kind: FortuneKind, thread: ChatThread, onChange: (thread: ChatThread) => void, limit: number) {
  const [text, setText] = useState("");
  const [asking, setAsking] = useState<string | null>(null);
  const [error, setError] = useState("");
  async function send(raw: string) {
    const question = raw.trim();
    if (!question || asking) return;
    if (!thread.turns.length) trackEvent("saju_chat_start", { kind });
    setAsking(question);
    setText("");
    setError("");
    const reply = await ask(thread.pass, question);
    setAsking(null);
    if (reply.answer && reply.pass) {
      const used = reply.used ?? thread.used + 1;
      trackEvent("saju_chat_turn", { kind, turn: used });
      return onChange({ pass: reply.pass, used, turns: [...thread.turns, { q: question, a: reply.answer }] });
    }
    if (reply.code === "limit") return onChange({ ...thread, used: limit });
    setError(reply.error ?? "답변을 받지 못했어요. 다시 보내 주세요.");
    setText(question);
  }
  return { text, setText, asking, error, send };
}

const Mine = ({ children }: { children: string }) => (
  <p className="ml-auto w-fit max-w-[85%] whitespace-pre-line break-words rounded-2xl rounded-tr-sm bg-primary px-4 py-2.5 text-[15px] text-primary-foreground">{children}</p>
);

export function FortuneChat({ kind, member, thread, onChange, onLeave, next }: {
  kind: FortuneKind; member: boolean; thread: ChatThread; onChange: (thread: ChatThread) => void; onLeave: () => void; next: string;
}) {
  const { turns: limit } = fortuneLimits(member);
  const { text, setText, asking, error, send } = useAsk(kind, thread, onChange, limit);
  const character = FORTUNE_CHARACTERS[kind];
  const left = Math.max(0, limit - thread.used);
  const end = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (thread.turns.length || asking) end.current?.scrollIntoView({ block: "end" });
  }, [thread.turns.length, asking]);
  return (
    <div data-track-mask className="flex flex-col gap-4">
      <div className="flex flex-col gap-3" aria-live="polite">
        {!thread.turns.length && !asking && <p className="py-6 text-center text-sm text-muted-foreground">방금 본 결과에서 궁금한 점을 물어보세요.</p>}
        {thread.turns.map((t, i) => (
          <div key={i} className="flex flex-col gap-3"><Mine>{t.q}</Mine><Speech character={character}>{t.a}</Speech></div>
        ))}
        {asking && <><Mine>{asking}</Mine><p className="flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="size-4 animate-spin" />답을 고르고 있어요</p></>}
      </div>
      {error && <p role="alert" className="text-sm text-[#ff9d92]">{error}</p>}
      {left > 0 ? (
        <>
          {!thread.turns.length && (
            <div className="flex flex-wrap gap-2">
              {character.suggest.map((q) => <Button key={q} type="button" variant="outline" className="h-10 rounded-full" disabled={Boolean(asking)} onClick={() => void send(q)}>{q}</Button>)}
            </div>
          )}
          <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); void send(text); }}>
            <Input value={text} onChange={(e) => setText(e.target.value)} maxLength={QUESTION_MAX} aria-label="질문" placeholder="궁금한 걸 물어보세요" className="h-11 flex-1 rounded-xl text-base" />
            <Button type="submit" size="icon-lg" className="size-11 rounded-xl" aria-label="보내기" disabled={Boolean(asking) || !text.trim()}><SendHorizontal /></Button>
          </form>
          <p className="text-xs text-muted-foreground">이 결과로 {left}번 더 물어볼 수 있어요. AI가 답해요.</p>
        </>
      ) : member ? (
        <p className="py-3 text-center text-sm text-muted-foreground">이 결과로 물어볼 수 있는 횟수를 다 썼어요.</p>
      ) : (
        <div className="flex flex-col gap-2">
          <p className="break-keep py-2 text-center text-sm text-muted-foreground">비회원은 결과마다 3번까지 물어볼 수 있어요. 가입하면 15번까지 이어서 물어볼 수 있어요.</p>
          <JoinLinks next={next} onLeave={onLeave} />
        </div>
      )}
      <div ref={end} />
    </div>
  );
}
