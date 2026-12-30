"use client";

import { useState, useTransition } from "react";
import { Check, GalleryVerticalEnd, ImageIcon, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { deleteImages } from "@/app/(main)/ai-image/actions";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Skeleton } from "@/components/ui/skeleton";
import { POINT_NAME } from "@/lib/config";
import type { ImageBatch } from "@/lib/queries/images";
import { cn } from "@/lib/utils";
import { HISTORY_SELECT_MAX } from "./constants";

/**
 * 「지난 작업」 목록: 한 번 그린 요청을 썸네일 하나로(키워드로 만든 것은 배지, 장수 배지) 2열로 보여 준다.
 * 누르면 그때 설정과 그림을 작업대로 불러오고, 「고르기」로 여러 개를 골라 지운다.
 */
export function HistoryPanel({
  batches,
  selectedId,
  onSelect,
  onDeleted,
}: {
  /** null이면 불러오는 중 */
  batches: ImageBatch[] | null;
  selectedId: string | null;
  onSelect: (batch: ImageBatch) => void;
  onDeleted: (batchIds: string[]) => void;
}) {
  const [editing, setEditing] = useState(false);
  const [picked, setPicked] = useState<string[]>([]);
  const [confirm, setConfirm] = useState(false);
  const [pending, startTransition] = useTransition();

  function toggle(batchId: string) {
    setPicked((prev) => {
      if (prev.includes(batchId)) return prev.filter((id) => id !== batchId);
      if (prev.length >= HISTORY_SELECT_MAX) {
        toast.info(`한 번에 ${HISTORY_SELECT_MAX}개까지 고를 수 있어요`);
        return prev;
      }
      return [...prev, batchId];
    });
  }

  function stopEditing() {
    setEditing(false);
    setPicked([]);
  }

  function remove() {
    const ids = (batches ?? []).filter((b) => picked.includes(b.batchId)).flatMap((b) => b.images.map((i) => i.id));
    startTransition(async () => {
      const res = await deleteImages(ids);
      if (!res.ok) return void toast.error("지우지 못했어요. 잠시 후 다시 해 주세요");
      onDeleted(picked);
      setConfirm(false);
      stopEditing();
      toast.success("지난 작업을 지웠어요");
    });
  }

  return (
    <div className="flex h-full min-h-0 w-full flex-col gap-4">
      <div className="flex min-h-11 items-center gap-2">
        <span className="flex-1 truncate text-title">
          {editing ? `${picked.length}개 골랐어요` : `지난 작업${batches?.length ? ` ${batches.length}` : ""}`}
        </span>
        {batches && batches.length > 0 && (
          <Button type="button" variant="secondary" size="lg" onClick={() => (editing ? stopEditing() : setEditing(true))}>
            {editing ? "취소" : "고르기"}
          </Button>
        )}
      </div>

      <div className="-m-1 min-h-0 flex-1 overflow-y-auto overscroll-contain p-1">
        {batches === null ? (
          <div className="grid grid-cols-2 gap-2.5">
            {Array.from({ length: 6 }, (_, i) => (
              <Skeleton key={i} className="aspect-[4/5] rounded-poster" />
            ))}
          </div>
        ) : batches.length === 0 ? (
          <div className="flex flex-col items-center gap-2 px-2 py-16 text-center">
            <ImageIcon className="size-8 text-muted-foreground" />
            <p className="text-sm font-semibold">아직 만든 그림이 없어요</p>
            <p className="text-label text-muted-foreground">그린 그림은 여기에 모여요. 누르면 그때 설정을 다시 불러와요.</p>
          </div>
        ) : (
          <ul className="grid grid-cols-2 gap-2.5">
            {batches.map((b) => {
              const checked = picked.includes(b.batchId);
              const selected = !editing && b.batchId === selectedId;
              const cover = b.images[0];
              return (
                <li key={b.batchId}>
                  <button
                    type="button"
                    onClick={() => (editing ? toggle(b.batchId) : onSelect(b))}
                    aria-pressed={editing ? checked : selected}
                    aria-label={`${b.pro ? "문장으로" : "키워드로"} 만든 그림 ${b.count}장`}
                    className={cn(
                      "relative block aspect-[4/5] w-full overflow-hidden rounded-poster bg-secondary outline-offset-2 transition-transform active:scale-[0.98]",
                      selected || checked ? "outline outline-2 outline-primary" : "outline-none",
                    )}
                  >
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    {cover && <img src={cover.url} alt="" loading="lazy" className="absolute inset-0 size-full object-cover object-top" />}
                    {!b.pro && (
                      <span className="absolute left-2 top-2 rounded-md bg-black/60 px-1.5 py-0.5 text-label text-white">키워드</span>
                    )}
                    <span className="absolute bottom-2 right-2 flex items-center gap-1 rounded-md bg-black/60 px-1.5 py-0.5 text-label text-white">
                      <GalleryVerticalEnd className="size-3.5" />
                      {b.count}
                    </span>
                    {editing && (
                      <span
                        className={cn(
                          "absolute right-2 top-2 flex size-5 items-center justify-center rounded-full border-2 border-white",
                          checked ? "bg-primary" : "bg-black/40",
                        )}
                      >
                        {checked && <Check className="size-3 text-primary-foreground" />}
                      </span>
                    )}
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </div>

      {editing && (
        <Button type="button" variant="destructive" size="lg" className="w-full" disabled={!picked.length} onClick={() => setConfirm(true)}>
          {picked.length ? `${picked.length}개 지우기` : "지울 작업을 골라 주세요"}
        </Button>
      )}

      <Dialog open={confirm} onOpenChange={setConfirm}>
        <DialogContent className="sm:max-w-sm" showCloseButton={false}>
          <DialogHeader>
            <DialogTitle>고른 작업을 지울까요?</DialogTitle>
            <DialogDescription>
              작업에 든 그림이 모두 지워지고 되돌릴 수 없어요. 쓴 {POINT_NAME}은 돌려드리지 않아요.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter className="flex-row gap-2 sm:justify-stretch">
            <Button type="button" variant="secondary" size="lg" className="flex-1" onClick={() => setConfirm(false)}>
              그대로 두기
            </Button>
            <Button type="button" variant="destructive" size="lg" className="flex-1" disabled={pending} onClick={remove}>
              {pending && <Loader2 className="animate-spin" />}
              지우기
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
