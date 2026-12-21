"use client";

import { useTransition } from "react";
import { Bookmark, Check } from "lucide-react";
import { toast } from "sonner";
import { saveResumeHint } from "@/app/(main)/chats/actions";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { RESUME_HINTS, RESUME_LABELS, type ResumeHint } from "@/lib/resume-hint";

export function ResumeDialog({ roomId, hint, onClose, onSave }: {
  roomId: string;
  hint?: string | null;
  onClose: () => void;
  onSave?: (hint: ResumeHint | null) => void;
}) {
  const [pending, startTransition] = useTransition();
  function save(value: ResumeHint | null) {
    startTransition(async () => {
      try {
        const result = await saveResumeHint(roomId, value);
        if (!result.ok) return void toast.error(result.error);
        onSave?.(value);
        toast.success(value ? "이 방을 이어보기에 고정했어요" : "이어보기 고정을 해제했어요");
        onClose();
      } catch {
        toast.error("저장하지 못했어요. 다시 시도해 주세요.");
      }
    });
  }
  return (
    <Dialog open onOpenChange={open => !open && !pending && onClose()}>
      <DialogContent data-track-mask className="sm:max-w-sm">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2"><Bookmark className="size-5" />다음에 계속</DialogTitle>
          <DialogDescription>
            다음에 할 일을 고르면 내 홈과 채팅 목록에서 이 방을 먼저 보여 드려요. 캐릭터에게는 전해지지 않아요.
          </DialogDescription>
        </DialogHeader>
        <div className="flex flex-col divide-y text-sm">
          {RESUME_HINTS.map(value => (
            <button type="button" key={value} disabled={pending} aria-pressed={hint === value} onClick={() => save(value)}
              className="flex min-h-12 items-center justify-between gap-2 text-left font-medium hover:text-primary aria-pressed:text-primary">
              {RESUME_LABELS[value]}{hint === value && <Check className="size-4" />}
            </button>
          ))}
          {hint && <button type="button" disabled={pending} onClick={() => save(null)}
            className="min-h-12 text-left text-muted-foreground hover:text-foreground">고정 해제</button>}
        </div>
      </DialogContent>
    </Dialog>
  );
}
