import { useRef, useState } from "react";
import { storedCast, storedScenarios } from "@/app/(main)/character/stored-draft";
import { ReplyContent } from "@/components/chat/reply-content";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { castKey } from "@/lib/cast-format";
import { openingSplit, suggestedBoundary } from "@/lib/opening-input";
import { publicScene } from "@/lib/opening-scene";
import { DRAFT_LIMITS, type CharacterDraft, type DraftScenario } from "@/lib/validation/character";
import { Button } from "./button";
import { CharCount } from "./field";

export type OpeningFields = Pick<DraftScenario, "situation" | "firstMessage" | "castIds" | "firstSpeakerId">;

function Part({ label, value, max }: { label: string; value: string; max: number }) {
  return (
    <div className="min-w-0 space-y-1">
      <div className="flex flex-wrap justify-between gap-1 text-sm font-medium">
        {label} <CharCount count={value.length} max={max} />
      </div>
      <p className="max-h-32 overflow-auto rounded-lg bg-muted p-2 text-sm whitespace-pre-wrap break-words">
        {value.slice(0, max) || "미입력"}
        {value.length > max && <mark className="bg-destructive/15 text-destructive">{value.slice(max)}</mark>}
      </p>
      {value.length > max && <p className="text-xs text-destructive">{(max + 1).toLocaleString("ko-KR")}번째 글자부터 한도를 넘어요.</p>}
    </div>
  );
}

export function OpeningDialog({ draft, scenario, onClose, onApply, reply: ReplySegments = ReplyContent }: {
  reply?: typeof ReplyContent;
  draft: CharacterDraft; scenario: DraftScenario; onClose: () => void; onApply: (fields: OpeningFields) => void;
}) {
  const field = useRef<HTMLTextAreaElement>(null);
  const [source, setSource] = useState(scenario.situation + scenario.firstMessage);
  const [at, setAt] = useState<number | null>(scenario.firstMessage ? scenario.situation.length : null);
  const [speaker, setSpeaker] = useState(scenario.firstSpeakerId ?? "");
  const { situation, firstMessage, valid } = openingSplit(source, at);
  const cast = draft.cast.filter(m => m.name.trim());
  const marker = /^(\s*)@([^@\n]{1,30})@/.exec(firstMessage);
  const marked = marker && cast.find(m => [m.name, ...m.aliases].some(n => castKey(n) === castKey(marker[2])));
  const selected = marked?.id ?? (marker ? "" : speaker);
  // 이미 저장된 두 칸을 그대로 다시 적용할 때 명시한 @이름@ 때문에 기본 화자와 장면 명단을 덮지 않는다.
  const unchanged = firstMessage === scenario.firstMessage && speaker === (scenario.firstSpeakerId ?? "");
  const firstSpeakerId = unchanged ? scenario.firstSpeakerId : selected || undefined;
  const castIds = new Set(scenario.castIds);
  if (!unchanged && firstSpeakerId) castIds.add(firstSpeakerId);
  const patch: OpeningFields = { situation, firstMessage, firstSpeakerId, castIds: castIds.size ? [...castIds] : undefined };
  const scene = valid && publicScene(storedScenarios([{ ...scenario, ...patch }], draft.details)[0],
    { char: draft.name || "캐릭터", user: "당신" }, storedCast(draft.cast, draft.images), draft.images);
  const resolve = (name: string) => scene ? scene.faces.find(f => f.name === name) ?? null : null;

  function choose(position: number | null) {
    setAt(position);
    if (position === null) return;
    field.current?.focus();
    field.current?.setSelectionRange(position, position);
  }

  return (
    <Dialog open onOpenChange={open => { if (!open) onClose(); }}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-xl" data-track-mask>
        <DialogHeader>
          <DialogTitle>전문 붙여넣기</DialogTitle>
          <DialogDescription>마지막 말풍선이 시작될 곳에 커서를 놓고 경계를 정하세요. 적용하기 전에는 기존 두 칸이 바뀌지 않아요.</DialogDescription>
        </DialogHeader>
        <textarea ref={field} aria-label="인트로 전문" rows={6} className="min-w-0 rounded-lg border p-3 text-base" value={source}
          placeholder={'늦은 밤 서점.\n@수현@ “기다렸어?”\n“나도 방금 왔어.”'}
          onChange={e => { setSource(e.target.value); setAt(suggestedBoundary(e.target.value)); }} />
        <div className="flex flex-wrap items-center gap-2">
          <Button type="button" variant="outline" className="h-11" onClick={() => choose(field.current?.selectionStart ?? null)}>커서부터 첫 대사로</Button>
          {at !== null && <button type="button" className="min-h-11 px-1 text-[13px] text-primary underline underline-offset-4" onClick={() => choose(at)}>경계 보기 · {at + 1}번째 글자</button>}
        </div>
        <label className="flex flex-wrap items-center gap-3 text-sm font-medium">
          마지막 말풍선 화자
          <select className="h-11 max-w-full rounded-lg border bg-background px-3" value={selected}
            onChange={e => {
              const id = e.target.value;
              setSpeaker(id);
              if (marker) {
                const name = cast.find(m => m.id === id)?.name || draft.name;
                setSource(situation + firstMessage.replace(marker[0], () => marker[1] + (name ? `@${name}@` : "")));
              }
            }}>
            <option value="">{marker && !marked ? marker[2] : draft.name || "캐릭터 본인"}</option>
            {cast.map(m => <option key={m.id} value={m.id}>{m.name}</option>)}
          </select>
        </label>
        <p className="text-xs leading-relaxed text-muted-foreground">고른 인물은 시작 장면에도 추가돼요. 첫 대사 앞에 @이름@이 있으면 화자를 바꿀 때 그 표시도 바뀌어요.</p>
        <details className="text-sm">
          <summary className="min-h-11 cursor-pointer py-3">적용 전 두 칸 보기</summary>
          <Part label="첫 상황" value={scenario.situation} max={DRAFT_LIMITS.situation} />
          <Part label="첫 대사" value={scenario.firstMessage} max={DRAFT_LIMITS.firstMessage} />
        </details>
        <div className="grid min-w-0 gap-3">
          <Part label="적용 후 첫 상황" value={situation} max={DRAFT_LIMITS.situation} />
          <Part label="적용 후 첫 대사" value={firstMessage} max={DRAFT_LIMITS.firstMessage} />
          {scene ? (
            <div className="flex min-w-0 flex-col gap-3 rounded-xl border p-3 text-sm">
              <strong>공개 첫 장면</strong>
              <ReplySegments source="situation" segments={scene.situation} character={scene.first} resolveSpeaker={resolve} textClassName="leading-relaxed" />
              <ReplySegments source="opening" segments={scene.opening} character={scene.first} resolveSpeaker={resolve} textClassName="leading-relaxed" />
            </div>
          ) : <p className="text-sm text-muted-foreground">첫 상황과 첫 대사가 모두 필요해요. 두 칸의 길이에 맞게 경계를 골라 주세요.</p>}
        </div>
        <DialogFooter>
          <Button type="button" variant="outline" className="h-11" onClick={onClose}>취소</Button>
          <Button type="button" className="h-11" disabled={!valid} onClick={() => onApply(patch)}>두 칸에 적용</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
