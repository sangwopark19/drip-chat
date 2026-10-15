"use client";

import { useEffect, useState, useTransition } from "react";
import { FileClock, Loader2, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { deleteDraftSnapshot, getDraftSnapshot, listDraftSnapshots, type DraftSnapshotItem } from "@/app/(main)/character/actions";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { relativeTime } from "@/lib/format";
import type { CharacterDraft } from "@/lib/validation/character";
import { ConfirmDialog } from "./confirm-dialog";

/** 헤더의 "임시 저장 내역": 스냅샷 목록·불러오기·삭제 */
export function DraftHistorySheet({
  open,
  onOpenChange,
  characterId,
  onLoad,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  characterId?: string;
  onLoad: (draft: CharacterDraft) => void;
}) {
  const [items, setItems] = useState<DraftSnapshotItem[] | null>(null);
  const [confirm, setConfirm] = useState<DraftSnapshotItem | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [, startTransition] = useTransition();

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    void listDraftSnapshots().then((res) => {
      if (cancelled) return;
      if (!res.ok) {
        toast.error(res.error);
        setItems([]);
      } else setItems(res.data);
    });
    return () => {
      cancelled = true;
    };
  }, [open]);

  function load(item: DraftSnapshotItem) {
    setBusy(item.id);
    startTransition(async () => {
      const res = await getDraftSnapshot(item.id);
      setBusy(null);
      if (!res.ok) return void toast.error(res.error);
      onLoad(res.data.draft);
      onOpenChange(false);
      toast.success("임시 저장 내용을 불러왔어요");
    });
  }

  function remove(item: DraftSnapshotItem) {
    setBusy(item.id);
    startTransition(async () => {
      const res = await deleteDraftSnapshot(item.id);
      setBusy(null);
      if (!res.ok) return void toast.error(res.error);
      setItems((list) => list?.filter((i) => i.id !== item.id) ?? null);
    });
  }

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side="right" className="w-full gap-0 sm:max-w-md">
        <SheetHeader>
          <SheetTitle>임시 저장 내역</SheetTitle>
          <SheetDescription>임시 저장할 때마다 최대 50개까지, 저장한 날부터 1년 동안 보관해요.</SheetDescription>
        </SheetHeader>
        <div className="flex-1 overflow-y-auto px-4 pb-6">
          {items === null ? (
            <div className="flex justify-center py-16">
              <Loader2 className="size-6 animate-spin text-muted-foreground" />
            </div>
          ) : items.length === 0 ? (
            <div className="flex flex-col items-center gap-2 py-16 text-center text-sm text-muted-foreground">
              <FileClock className="size-7" />
              아직 임시 저장한 내용이 없어요.
            </div>
          ) : (
            <ul className="flex flex-col gap-2">
              {items.map((item) => (
                <li key={item.id} className="flex items-center gap-3 rounded-xl border border-border/70 bg-card px-3 py-2.5">
                  <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                    <p className="truncate text-sm font-medium">{item.name.trim() || "이름 없는 캐릭터"}</p>
                    <p className="flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
                      <span>{relativeTime(item.updatedAt)}</span>
                      {item.characterId && item.characterId === characterId && (
                        <span className="rounded-full bg-primary/15 px-1.5 text-[10px] text-primary">이 캐릭터</span>
                      )}
                      {item.revision && <span className="rounded-full bg-sky-500/15 px-1.5 text-[10px] text-sky-400">수정 초안</span>}
                      {item.characterStatus === "deleted" && (
                        <span className="rounded-full bg-zinc-500/20 px-1.5 text-[10px]">삭제된 캐릭터</span>
                      )}
                    </p>
                  </div>
                  <Button type="button" size="sm" variant="secondary" disabled={busy === item.id} onClick={() => setConfirm(item)}>
                    {busy === item.id ? <Loader2 className="animate-spin" /> : null}
                    불러오기
                  </Button>
                  <Button
                    type="button"
                    size="icon-sm"
                    variant="ghost"
                    disabled={busy === item.id}
                    onClick={() => remove(item)}
                    aria-label="임시 저장 내역 삭제"
                    className="text-muted-foreground hover:text-destructive"
                  >
                    <Trash2 />
                  </Button>
                </li>
              ))}
            </ul>
          )}
        </div>
        <ConfirmDialog
          open={Boolean(confirm)}
          onOpenChange={(v) => !v && setConfirm(null)}
          title="이 내용으로 바꿀까요?"
          description="지금 편집 중인 내용이 임시 저장한 내용으로 바뀌어요. 저장하지 않은 내용은 사라져요."
          confirmLabel="불러오기"
          onConfirm={() => confirm && load(confirm)}
        />
      </SheetContent>
    </Sheet>
  );
}
