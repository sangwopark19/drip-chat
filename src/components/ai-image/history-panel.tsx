"use client";

import { useState, useTransition } from "react";
import { Check, GalleryVerticalEnd, ImageIcon, Loader2, PanelLeftClose, PanelLeftOpen } from "lucide-react";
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
 * 「AI 생성 기록」 (투킷 왼쪽 열): 요청 단위 정사각 썸네일 2열, 프로 생성은 PRO 배지, 장수 배지.
 * 누르면 그때의 프롬프트·설정과 결과를 불러온다. 「편집」으로 여러 기록을 골라 지운다.
 * 데스크톱은 접고 펼치는 열(80px ↔ 280px), 휴대폰은 시트 안에 펼친 모양으로 넣는다.
 */
export function HistoryPanel({
  batches,
  selectedId,
  onSelect,
  onDeleted,
  collapsed,
  onCollapsedChange,
  className,
}: {
  /** null이면 불러오는 중 */
  batches: ImageBatch[] | null;
  selectedId: string | null;
  onSelect: (batch: ImageBatch) => void;
  onDeleted: (batchIds: string[]) => void;
  /** 데스크톱 접힘 상태 (휴대폰 시트에서는 넘기지 않는다) */
  collapsed?: boolean;
  onCollapsedChange?: (collapsed: boolean) => void;
  className?: string;
}) {
  const [editing, setEditing] = useState(false);
  const [picked, setPicked] = useState<string[]>([]);
  const [confirm, setConfirm] = useState(false);
  const [pending, startTransition] = useTransition();
  const collapsible = onCollapsedChange !== undefined;

  if (collapsible && collapsed) {
    return (
      <aside className={cn("flex h-full w-20 shrink-0 flex-col border-r border-border transition-[width] duration-200", className)}>
        <button
          type="button"
          onClick={() => onCollapsedChange(false)}
          aria-label="AI 생성 기록 펼치기"
          className="flex h-full w-full flex-col items-center px-5 py-4 text-muted-foreground hover:text-foreground"
        >
          <span className="flex h-10 items-center">
            <PanelLeftOpen className="size-6" />
          </span>
        </button>
      </aside>
    );
  }

  function toggle(batchId: string) {
    setPicked((prev) => {
      if (prev.includes(batchId)) return prev.filter((id) => id !== batchId);
      if (prev.length >= HISTORY_SELECT_MAX) {
        toast.info(`생성 기록 삭제 선택은 최대 ${HISTORY_SELECT_MAX}개까지 선택할 수 있어요`);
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
      if (!res.ok) return void toast.error("AI 생성 기록을 삭제하지 못했어요\n잠시 후 다시 시도해 주세요");
      onDeleted(picked);
      setConfirm(false);
      stopEditing();
      toast.success("AI 생성 기록 삭제가 완료됐어요");
    });
  }

  return (
    <aside
      className={cn(
        "flex h-full min-h-0 shrink-0 flex-col items-start gap-6 px-5 py-4",
        collapsible && "w-[280px] border-r border-border transition-[width] duration-200",
        className,
      )}
    >
      <div className="flex h-10 w-full items-center gap-1.5">
        {collapsible && (
          <button
            type="button"
            onClick={() => onCollapsedChange(true)}
            aria-label="AI 생성 기록 접기"
            className="shrink-0 rounded-md text-foreground active:scale-95"
          >
            <PanelLeftClose className="size-6" />
          </button>
        )}
        <span className="flex-1 truncate text-base font-medium">
          {editing ? `${picked.length}개의 생성 기록` : "AI 생성 기록"}
        </span>
        {batches && batches.length > 0 && (
          <Button type="button" variant="secondary" onClick={() => (editing ? stopEditing() : setEditing(true))} className="h-10 px-2 text-base">
            {editing ? "취소" : "편집"}
          </Button>
        )}
      </div>

      <div className="min-h-0 w-full flex-1 overflow-y-auto overscroll-contain">
        {batches === null ? (
          <div className="grid w-full grid-cols-2 gap-3">
            {Array.from({ length: 6 }, (_, i) => (
              <Skeleton key={i} className="aspect-square rounded-lg" />
            ))}
          </div>
        ) : batches.length === 0 ? (
          <div className="flex flex-col items-center gap-2 px-2 py-16 text-center">
            <ImageIcon className="size-8 text-muted-foreground" />
            <p className="text-sm font-semibold">아직 AI로 생성된 이미지가 없어요</p>
            <p className="whitespace-pre-line text-xs leading-relaxed text-muted-foreground">
              {"AI로 이미지를 생성하면\n생성할 당시의 프롬프트와 설정값을 볼 수 있어요"}
            </p>
          </div>
        ) : (
          <ul className="grid w-full grid-cols-2 gap-3">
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
                    aria-label={`${b.pro ? "프로" : "일반"} 생성 기록 ${b.count}장`}
                    className={cn(
                      "relative flex aspect-square w-full items-center justify-center overflow-hidden rounded-lg border bg-secondary transition-transform active:scale-[0.97]",
                      selected || checked ? "border-primary" : "border-transparent",
                    )}
                  >
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    {cover && <img src={cover.url} alt="" loading="lazy" className="absolute inset-0 size-full object-cover object-top" />}
                    {b.pro && (
                      <span
                        className={cn(
                          "absolute -right-px -top-px rounded-bl-md py-0.5 pl-2 pr-1.5 text-xs text-white",
                          selected ? "bg-primary" : "bg-black/50",
                        )}
                      >
                        PRO
                      </span>
                    )}
                    <span className="absolute bottom-2 right-2 flex items-center gap-1 rounded-sm bg-black/50 px-1 py-0.5 text-sm text-white">
                      <GalleryVerticalEnd className="size-4" />
                      {b.count}
                    </span>
                    {editing && (
                      <span
                        className={cn(
                          "absolute left-2 top-2 flex size-5 items-center justify-center rounded-full border-2 border-white",
                          checked ? "bg-primary" : "bg-black/40",
                        )}
                      >
                        {checked && <Check className="size-3 text-white" />}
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
        <Button type="button" variant="destructive" className="h-11 w-full" disabled={!picked.length} onClick={() => setConfirm(true)}>
          삭제
        </Button>
      )}

      <Dialog open={confirm} onOpenChange={setConfirm}>
        <DialogContent className="sm:max-w-sm" showCloseButton={false}>
          <DialogHeader>
            <DialogTitle>AI 생성 기록 삭제</DialogTitle>
            <DialogDescription className="whitespace-pre-line">
              {`선택한 생성 기록을 삭제할까요?\n생성 기록을 삭제하면 복구할 수 없으며,\n차감된 ${POINT_NAME}은 환불되지 않아요`}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter className="flex-row gap-2 sm:justify-stretch">
            <Button type="button" variant="secondary" className="flex-1" onClick={() => setConfirm(false)}>
              취소
            </Button>
            <Button type="button" variant="destructive" className="flex-1" disabled={pending} onClick={remove}>
              {pending && <Loader2 className="animate-spin" />}
              삭제
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </aside>
  );
}
