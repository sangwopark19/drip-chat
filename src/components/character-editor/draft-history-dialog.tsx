"use client";

import { useEffect, useState, useTransition } from "react";
import { Check, FileClock, Loader2, Megaphone } from "lucide-react";
import { toast } from "sonner";
import { deleteDraftSnapshot, getDraftSnapshot, listDraftSnapshots, type DraftSnapshotItem } from "@/app/(main)/character/actions";
import { AreunMark } from "@/components/brand/logo";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { cn } from "@/lib/utils";
import type { CharacterDraft } from "@/lib/validation/character";
import { ConfirmDialog } from "./confirm-dialog";
import { formatStamp } from "./restore-dialogs";

/** 목록 썸네일 (서버가 대표 이미지 주소를 함께 주면 쓴다) */
function thumbnailOf(item: DraftSnapshotItem): string | null {
  const url = (item as DraftSnapshotItem & { imageUrl?: unknown }).imageUrl;
  return typeof url === "string" && url ? url : null;
}

/** 상단의 「임시 저장 내역」 (투킷 DraftHistory): 한 줄 골라 불러오기, 「편집」으로 여러 개 삭제 */
export function DraftHistoryDialog({
  open,
  onOpenChange,
  onCloseAutoFocus,
  characterId,
  dirty,
  onLoad,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** 닫힌 뒤 초점을 돌려줄 곳을 정한다 (편집기가 연 버튼) */
  onCloseAutoFocus?: (event: Event) => void;
  characterId?: string;
  /** 저장하지 않은 변경이 있으면 불러오기 전에 확인한다 */
  dirty: boolean;
  onLoad: (draft: CharacterDraft) => void;
}) {
  const [items, setItems] = useState<DraftSnapshotItem[] | null>(null);
  const [editing, setEditing] = useState(false);
  const [picked, setPicked] = useState<string | null>(null);
  const [checked, setChecked] = useState<Set<string>>(new Set());
  const [confirm, setConfirm] = useState<"load" | "delete" | null>(null);
  const [pending, startTransition] = useTransition();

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

  function close(v: boolean) {
    onOpenChange(v);
    if (!v) {
      setItems(null);
      setEditing(false);
      setPicked(null);
      setChecked(new Set());
    }
  }

  function load() {
    if (!picked) return;
    startTransition(async () => {
      const res = await getDraftSnapshot(picked);
      if (!res.ok) return void toast.error(res.error);
      onLoad(res.data.draft);
      close(false);
      toast.success("임시 저장 내용을 불러왔어요");
    });
  }

  function removeChecked() {
    const ids = [...checked];
    startTransition(async () => {
      const removed: string[] = [];
      for (const id of ids) {
        const res = await deleteDraftSnapshot(id);
        if (res.ok) removed.push(id);
        else toast.error(res.error);
      }
      setItems((list) => list?.filter((i) => !removed.includes(i.id)) ?? null);
      setChecked(new Set());
      setEditing(false);
      if (picked && removed.includes(picked)) setPicked(null);
    });
  }

  function toggleChecked(id: string) {
    setChecked((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  const selected = items?.find(item => item.id === picked);
  return (
    <Dialog open={open} onOpenChange={close}>
      <DialogContent onCloseAutoFocus={onCloseAutoFocus} className="flex max-h-[88dvh] flex-col gap-3 sm:max-w-md">
        <DialogHeader>
          <DialogTitle>임시 저장 내역</DialogTitle>
          <DialogDescription className="flex items-center gap-1.5 rounded-lg bg-muted/60 px-3 py-2 text-xs">
            <Megaphone className="size-3.5 shrink-0 text-primary" />
            임시 저장한 날짜를 기준으로 1년간 보관됩니다
          </DialogDescription>
        </DialogHeader>

        {items === null ? (
          <div className="flex justify-center py-16">
            <Loader2 className="size-6 animate-spin text-muted-foreground" />
          </div>
        ) : items.length === 0 ? (
          <div className="flex flex-col items-center gap-2 py-12 text-center">
            <FileClock className="size-8 text-muted-foreground" />
            <p className="text-sm font-semibold">아직 임시 저장된 내역이 없어요</p>
            <p className="whitespace-pre-line text-xs leading-relaxed text-muted-foreground">
              {"캐릭터 제작 중에 임시 저장 하면\n언제든지 내용을 수정할 수 있어요\n저장된 시점을 기준으로 최대 1년간 보관됩니다"}
            </p>
          </div>
        ) : (
          <>
            <div className="flex items-center justify-between">
              <p className="text-sm font-semibold">
                목록 <span className="tabular-nums text-primary">{items.length}</span>
              </p>
              {editing ? (
                <span className="flex gap-1">
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    disabled={pending}
                    onClick={() => {
                      setEditing(false);
                      setChecked(new Set());
                    }}
                  >
                    취소
                  </Button>
                  <Button
                    type="button"
                    variant="destructive"
                    size="sm"
                    disabled={!checked.size || pending}
                    onClick={() => setConfirm("delete")}
                  >
                    삭제{checked.size ? ` ${checked.size}` : ""}
                  </Button>
                </span>
              ) : (
                <Button type="button" variant="ghost" size="sm" onClick={() => setEditing(true)}>
                  편집
                </Button>
              )}
            </div>
            <ul className="-mx-1 flex min-h-0 flex-1 flex-col gap-1.5 overflow-y-auto px-1" data-track-mask>
              {items.map((item) => {
                const active = editing ? checked.has(item.id) : picked === item.id;
                const thumb = thumbnailOf(item);
                return (
                  <li key={item.id}>
                    <button
                      type="button"
                      onClick={() => (editing ? toggleChecked(item.id) : setPicked(active ? null : item.id))}
                      aria-pressed={active}
                      className={cn(
                        "flex w-full items-center gap-3 rounded-xl border px-3 py-2.5 text-left transition-colors",
                        active ? "border-primary bg-primary/10" : "border-border/70 hover:bg-accent/50",
                      )}
                    >
                      {editing && (
                        <span
                          aria-hidden
                          className={cn(
                            "flex size-5 shrink-0 items-center justify-center rounded-md border",
                            active ? "border-primary bg-primary text-primary-foreground" : "border-input",
                          )}
                        >
                          {active && <Check className="size-3.5" />}
                        </span>
                      )}
                      <span className="flex aspect-[3/4] w-12 shrink-0 items-center justify-center overflow-hidden rounded-lg bg-muted">
                        {thumb ? (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img src={thumb} alt="" className="size-full object-cover" />
                        ) : (
                          <AreunMark className="size-6 opacity-40 grayscale" />
                        )}
                      </span>
                      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                        <span className="truncate text-sm font-medium">{item.name.trim() || "이름 없는 캐릭터"}</span>
                        <span className="flex flex-wrap items-center gap-1.5 text-xs tabular-nums text-muted-foreground">
                          {formatStamp(item.updatedAt)}
                          {item.characterId && item.characterId === characterId && (
                            <span className="rounded-full bg-primary/15 px-1.5 text-xs text-primary">이 캐릭터</span>
                          )}
                          {item.revision && <span className="rounded-full bg-sky-500/15 px-1.5 text-xs text-sky-700 dark:text-sky-400">수정 초안</span>}
                          {item.characterStatus === "deleted" && (
                            <span className="rounded-full bg-zinc-500/20 px-1.5 text-xs">삭제된 캐릭터</span>
                          )}
                        </span>
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
            {!editing && (
              <DialogFooter>
                <Button
                  type="button"
                  disabled={!picked || pending}
                  onClick={() => (dirty ? setConfirm("load") : load())}
                  className="h-11 w-full font-semibold"
                >
                  {pending && <Loader2 className="animate-spin" />}
                  임시 저장 불러오기
                </Button>
              </DialogFooter>
            )}
          </>
        )}

        <ConfirmDialog
          open={confirm === "load"}
          onOpenChange={(v) => !v && setConfirm(null)}
          title="이 버전을 불러올까요?"
          description={<span className="flex flex-col gap-2">
            {selected && <strong className="break-words text-foreground">
              {selected.name.trim() || "이름 없는 캐릭터"} · {formatStamp(selected.updatedAt)}{selected.revision && " · 수정 초안"}
            </strong>}
            임시 저장하지 않은 변경은 사라져요.
          </span>}
          confirmLabel="불러오기"
          onConfirm={load}
        />
        <ConfirmDialog
          open={confirm === "delete"}
          onOpenChange={(v) => !v && setConfirm(null)}
          title="임시 저장 내역 삭제"
          description={`선택한 ${checked.size}개를 삭제할까요? 삭제한 내역은 되돌릴 수 없어요.`}
          confirmLabel="삭제"
          destructive
          onConfirm={removeChecked}
        />
      </DialogContent>
    </Dialog>
  );
}
