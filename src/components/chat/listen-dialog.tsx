"use client";

import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { POINT_NAME, TTS_COST_PER_100 } from "@/lib/config";
import { VOICE_PREVIEW_TEXT, type VoiceChoice, type VoiceQuote } from "@/lib/voices";
import { Segmented } from "./settings-fields";

export type ListenEstimate = { messageId: string; length: number; choices: VoiceQuote[] };

export function ListenDialog({ estimate, voice, onChoose, onClose, onListen }: {
  estimate: ListenEstimate;
  voice: VoiceChoice;
  onChoose: (voice: VoiceChoice) => void;
  onClose: () => void;
  onListen: (quote: VoiceQuote) => void;
}) {
  const choice = estimate.choices.find(c => c.id === voice) ?? estimate.choices[0];
  return (
    <Dialog open onOpenChange={open => { if (!open) onClose(); }}>
      <DialogContent className="max-h-[85dvh] overflow-y-auto">
        <DialogTitle>목소리 선택</DialogTitle>
        <DialogDescription>이 방에서만 바뀌어요. 목소리 선택과 예문 듣기는 무료예요.</DialogDescription>
        <Segmented label="목소리" options={estimate.choices.map(c => ({ value: c.id, label: c.label }))}
          value={choice.id} onChange={id => onChoose(id as VoiceChoice)} />
        {choice.sample && (
          <div className="space-y-2 rounded-xl bg-muted/60 p-3">
            <p className="text-sm leading-relaxed">{VOICE_PREVIEW_TEXT}</p>
            <audio className="w-full" key={choice.sample} aria-label={`${choice.label} 예문`} controls preload="none" src={choice.sample} />
          </div>
        )}
        <div aria-live="polite" className="space-y-1">
          <p className="text-sm font-semibold">{estimate.length.toLocaleString()}자 · 예상 차감 {choice.cost}{POINT_NAME}</p>
          <p className="text-xs leading-relaxed text-muted-foreground">
            {choice.cost ? `새로 만들 때 100자당 ${TTS_COST_PER_100}${POINT_NAME}이 들어요.` : "이 목소리로 만든 음성이 있어요."} 같은 대사·모델·목소리로 다시 들으면 무료예요.
          </p>
        </div>
        <Button onClick={() => onListen(choice)}>{choice.cost ? `${choice.cost}${POINT_NAME}으로 만들고 듣기` : "무료로 다시 듣기"}</Button>
      </DialogContent>
    </Dialog>
  );
}
