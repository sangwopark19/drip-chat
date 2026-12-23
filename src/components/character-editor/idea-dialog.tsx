"use client";

import { useEffect, useRef, useState } from "react";
import { Loader2, Sparkles } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";
import type { IdeaDraft } from "@/lib/ai/transfer";
import { AI_IDEA_LIMIT } from "@/lib/creation";
import { ideaChanges } from "./simple-draft";
import type { TabProps } from "./types";

export function IdeaDialog({ draft, update }: Pick<TabProps, "draft" | "update">) {
  const [open, setOpen] = useState(false);
  const [source, setSource] = useState("");
  const [result, setResult] = useState<{ data: IdeaDraft; mock?: boolean }>();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const request = useRef<AbortController | null>(null);
  const game = draft.chatSettings.game;
  const idea = game ? "game" : "character";
  const data = result?.data;
  useEffect(() => () => request.current?.abort(), []);

  function close() {
    request.current?.abort();
    request.current = null;
    setPending(false);
    setOpen(false);
  }

  async function generate() {
    if (request.current || !source.trim()) return;
    const controller = new AbortController();
    request.current = controller;
    setPending(true);
    setError("");
    try {
      const response = await fetch("/api/characters/transfer", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ source, idea }), signal: controller.signal,
      });
      const body = await response.json();
      if (controller.signal.aborted) return;
      if (response.ok && body?.data) setResult(body);
      else setError(body?.error || "초안을 만들지 못했어요. 다시 시도해 주세요.");
    } catch {
      if (!controller.signal.aborted) setError("응답을 받지 못했어요. 잠시 후 다시 시도해 주세요.");
    } finally {
      if (request.current === controller) {
        request.current = null;
        setPending(false);
      }
    }
  }

  return (
    <Dialog open={open} onOpenChange={value => value ? setOpen(true) : close()}>
      <DialogTrigger asChild>
        <Button type="button" size="sm" className="h-9"><Sparkles aria-hidden />AI 초안</Button>
      </DialogTrigger>
      <DialogContent className="max-h-[85dvh] overflow-y-auto sm:max-w-lg" data-track-mask>
        <DialogTitle>아이디어로 {game ? "게임" : "캐릭터"} 만들기</DialogTitle>
        <DialogDescription>적은 아이디어를 AI에 보내 초안을 만들어요. 저장하기 전에 모든 항목을 수정할 수 있어요.</DialogDescription>
        <label className="grid gap-2 font-semibold">작품 아이디어
          <Textarea maxLength={AI_IDEA_LIMIT} value={source} disabled={pending} className="min-h-24 font-normal"
            onChange={e => { setSource(e.target.value); setResult(undefined); setError(""); }}
            placeholder={game ? "한밤중 해안 마을에서 실종된 등대지기를 찾는 추리 게임" : "이름을 잊어버린 손님을 기억하는 심야 서점 주인"} />
        </label>
        {data && <div className="grid gap-3 break-keep text-sm leading-relaxed wrap-anywhere" aria-live="polite">
          {result.mock && <p className="text-xs text-primary">개발용 모의 초안이에요.</p>}
          <h3 className="text-base font-bold">{data.name}</h3>
          <p><strong>작품 소개</strong><br />{data.publicDescription}</p>
          <p><strong>첫 장면</strong><br />{data.situation}<br />{data.firstMessage}</p>
          <div className="grid gap-2 rounded-xl bg-muted p-3 whitespace-pre-wrap">
            <strong>AI 설정 · 비공개</strong>
            <p>{data.systemPrompt}</p>
            {game && !game.goal && <p>목표 · {data.goal}</p>}
            {game && !game.rules && <p>진행 규칙 · {data.rules}</p>}
          </div>
        </div>}
        {error && <p role="alert" className="text-destructive">{error}</p>}
        <div className="flex flex-wrap justify-end gap-2">
          {pending && <Button type="button" variant="outline" onClick={close}>취소</Button>}
          <Button type="button" variant={data ? "outline" : "default"} disabled={pending || !source.trim()} onClick={generate}>
            {pending && <Loader2 className="animate-spin" />}{pending ? "만드는 중" : data ? "다시 만들기" : "AI로 초안 만들기"}
          </Button>
          {data && <Button type="button" disabled={pending} onClick={() => {
            update(d => ideaChanges(d, data, idea));
            close();
          }}>빈칸에 적용</Button>}
        </div>
      </DialogContent>
    </Dialog>
  );
}
