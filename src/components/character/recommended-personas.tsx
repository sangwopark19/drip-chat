"use client";

import Link from "next/link";
import { useState, useTransition } from "react";
import { Copy, UserRound } from "lucide-react";
import { toast } from "sonner";
import { startWithPersona } from "@/app/(main)/chat/actions";
import { withNext } from "@/components/auth/safe-next";
import { PERSONAS_MAX, PERSONA_DESCRIPTION_MAX, PERSONA_NAME_MAX } from "@/components/me/limits";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";

export type Reader = { characterId: string; mine: { id: string; name: string }[] | null; resume?: number };
type Suggestion = { name: string; description: string };

export function RecommendedPersonas({ items, scene, reader }: { items: Suggestion[]; scene: string; reader?: Reader }) {
  const [editing, setEditing] = useState<number | undefined>(reader?.mine ? reader.resume : undefined);
  const selected = editing === undefined ? undefined : items[editing];
  const full = (reader?.mine?.length ?? 0) >= PERSONAS_MAX;
  return (
    <div className="space-y-2 text-sm">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="font-semibold">추천 페르소나</h3>
        <span className="flex items-center gap-1 text-xs text-muted-foreground"><UserRound className="size-3.5" />기본 · 내 페르소나 사용</span>
      </div>
      {items.map(({ name, description }, i) => (
        <details key={i} className="rounded-xl border bg-card px-3" open={reader?.resume === i || undefined}>
          <summary className="cursor-pointer py-3 font-medium wrap-anywhere">{name || "미입력"}</summary>
          <p className="whitespace-pre-wrap pb-3 leading-relaxed wrap-anywhere">{description || "미입력"}</p>
          {reader && (
            <div className="flex flex-wrap gap-2 pb-3">
              <Button variant="outline" size="sm" onClick={async () => {
                try { await navigator.clipboard.writeText(description); toast.success("설정을 복사했어요."); }
                catch { toast.error("글을 길게 눌러 직접 복사해 주세요."); }
              }}><Copy /> 설정 복사</Button>
              {reader.mine ? (
                <Button size="sm" onClick={() => setEditing(i)}>{full ? "기존 항목으로 새로 시작" : "수정해서 새로 시작"}</Button>
              ) : (
                <Button size="sm" asChild><Link href={withNext("/login", `/character/${reader.characterId}?scene=${encodeURIComponent(scene)}&recommendation=${i}`)}>로그인 후 수정해서 새로 시작</Link></Button>
              )}
            </div>
          )}
        </details>
      ))}
      {reader?.mine && selected && <PersonaDialog item={selected} mine={reader.mine} characterId={reader.characterId} scene={scene} close={() => setEditing(undefined)} />}
    </div>
  );
}

function PersonaDialog({ item, mine, characterId, scene, close }: {
  item: Suggestion; mine: NonNullable<Reader["mine"]>; characterId: string; scene: string; close: () => void;
}) {
  const [pending, start] = useTransition();
  const [draft, setDraft] = useState(item);
  const full = mine.length >= PERSONAS_MAX;
  const [existing, setExisting] = useState(full ? mine[0].id : "");
  const [error, setError] = useState("");
  return (
    <Dialog open onOpenChange={v => { if (!v && !pending) close(); }}>
      <DialogContent className="max-h-[85dvh] overflow-y-auto" data-track-mask>
        <DialogTitle>새 대화의 페르소나</DialogTitle>
        <DialogDescription>기본 페르소나와 이전 대화는 그대로 유지돼요. {full && "10개를 모두 사용 중이에요. 기존 항목을 골라 주세요."}</DialogDescription>
        {mine.length > 0 && (
          <select aria-label="사용할 페르소나" className="w-full rounded-lg border bg-background p-2" disabled={pending} value={existing} onChange={e => setExisting(e.target.value)}>
            {!full && <option value="">추천 설정으로 새로 만들기</option>}
            {mine.map(p => <option value={p.id} key={p.id}>{p.name}</option>)}
          </select>
        )}
        {!existing && <>
          <label className="text-sm">이름
            <input className="mt-1 block w-full rounded-lg border p-2" value={draft.name} maxLength={PERSONA_NAME_MAX}
              onChange={e => setDraft({ ...draft, name: e.target.value })} />
          </label>
          <label className="text-sm">설정 · {draft.description.length}/{PERSONA_DESCRIPTION_MAX}
            <textarea rows={7} className="mt-1 block w-full rounded-lg border p-2" value={draft.description} maxLength={PERSONA_DESCRIPTION_MAX}
              onChange={e => setDraft({ ...draft, description: e.target.value })} />
          </label>
        </>}
        {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
        <Button disabled={pending || (!existing && !draft.name.trim())} onClick={() => start(async () => {
          const result = await startWithPersona(characterId, scene, existing ? { id: existing } : draft);
          if (!result.ok) setError(result.error);
        })}>{existing ? "선택한 페르소나로 새로 시작" : "내 페르소나에 저장하고 새로 시작"}</Button>
      </DialogContent>
    </Dialog>
  );
}
