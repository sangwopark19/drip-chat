"use client";

import { useEffect, useState, useTransition } from "react";
import { Check, Loader2, Sparkles } from "lucide-react";
import { toast } from "sonner";
import { getMyCharacterDraft, listMyCharacterOptions, type MyCharacterOption } from "@/app/(main)/character/actions";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { relativeTime } from "@/lib/format";
import { cn } from "@/lib/utils";
import type { CharacterDraft } from "@/lib/validation/character";
import { ConfirmDialog } from "./confirm-dialog";

/** 열릴 때 내 캐릭터 목록을 한 번 불러온다 */
function useMyCharacters(open: boolean, excludeId?: string) {
  const [items, setItems] = useState<MyCharacterOption[] | null>(null);
  useEffect(() => {
    if (!open || items) return;
    let cancelled = false;
    void listMyCharacterOptions().then((res) => {
      if (cancelled) return;
      if (!res.ok) {
        toast.error(res.error);
        setItems([]);
      } else setItems(res.data);
    });
    return () => {
      cancelled = true;
    };
  }, [open, items]);
  return items?.filter((c) => c.id !== excludeId) ?? null;
}

function CharacterRow({
  c,
  onClick,
  selected,
}: {
  c: MyCharacterOption;
  onClick: () => void;
  selected?: boolean;
}) {
  const name = c.name.trim() || "이름 없는 캐릭터";
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={selected}
      className={cn(
        "flex w-full items-center gap-3 rounded-xl border px-3 py-2.5 text-left transition",
        selected ? "border-primary bg-primary/10" : "border-border/70 hover:bg-accent/50",
      )}
    >
      <span className="aspect-[3/4] w-12 shrink-0 overflow-hidden rounded-lg bg-muted">
        {c.imageUrl ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={c.imageUrl} alt="" className="size-full object-cover" />
        ) : (
          <span className="flex size-full items-center justify-center text-sm font-bold text-muted-foreground">{name.slice(0, 1)}</span>
        )}
      </span>
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="truncate text-sm font-medium">{name}</span>
        <span className="text-xs text-muted-foreground">
          {c.status === "published" ? "등록됨" : "임시 저장"} · {relativeTime(c.updatedAt)}
        </span>
      </span>
      {selected !== undefined && (
        <span
          aria-hidden
          className={cn(
            "flex size-5 shrink-0 items-center justify-center rounded-full border",
            selected ? "border-primary bg-primary text-primary-foreground" : "border-input",
          )}
        >
          {selected && <Check className="size-3" />}
        </span>
      )}
    </button>
  );
}

/** 「작품 불러오기」 (투킷 LoadCharacter): 내 다른 캐릭터를 골라 지금 폼을 덮어쓴다 */
export function LoadCharacterDialog({
  open,
  onOpenChange,
  onCloseAutoFocus,
  excludeId,
  onLoad,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** 닫힌 뒤 초점을 돌려줄 곳을 정한다 (편집기가 연 버튼) */
  onCloseAutoFocus?: (event: Event) => void;
  excludeId?: string;
  onLoad: (draft: CharacterDraft) => void;
}) {
  const items = useMyCharacters(open, excludeId);
  const [selected, setSelected] = useState<MyCharacterOption | null>(null);
  const [confirm, setConfirm] = useState(false);
  const [pending, startTransition] = useTransition();

  function close(v: boolean) {
    onOpenChange(v);
    if (!v) setSelected(null);
  }

  function load() {
    const c = selected;
    if (!c) return;
    startTransition(async () => {
      const res = await getMyCharacterDraft(c.id);
      if (!res.ok) return void toast.error(res.error);
      onLoad(res.data);
      close(false);
      toast.success(`'${c.name.trim() || "이름 없는 캐릭터"}' 내용을 불러왔어요`);
    });
  }

  return (
    <Dialog open={open} onOpenChange={close}>
      <DialogContent onCloseAutoFocus={onCloseAutoFocus} className="flex max-h-[88dvh] flex-col gap-3 sm:max-w-md">
        <DialogHeader>
          <DialogTitle>작품 불러오기</DialogTitle>
          <DialogDescription>내가 만든 캐릭터를 골라 지금 제작 중인 내용을 그 캐릭터 내용으로 채워요.</DialogDescription>
        </DialogHeader>
        {items === null ? (
          <div className="flex justify-center py-12">
            <Loader2 className="size-6 animate-spin text-muted-foreground" />
          </div>
        ) : items.length === 0 ? (
          <p className="flex flex-col items-center gap-2 py-10 text-center text-sm text-muted-foreground">
            <Sparkles className="size-6" />
            불러올 수 있는 다른 캐릭터가 없어요.
          </p>
        ) : (
          <div className="-mx-1 flex min-h-0 flex-1 flex-col gap-1.5 overflow-y-auto px-1" data-track-mask>
            {items.map((c) => (
              <CharacterRow
                key={c.id}
                c={c}
                selected={selected?.id === c.id}
                onClick={() => setSelected(selected?.id === c.id ? null : c)}
              />
            ))}
          </div>
        )}
        {items !== null && items.length > 0 && (
          <DialogFooter>
            <Button
              type="button"
              disabled={!selected || pending}
              onClick={() => setConfirm(true)}
              className="h-11 w-full font-semibold"
            >
              {pending && <Loader2 className="animate-spin" />}
              선택 완료
            </Button>
          </DialogFooter>
        )}
        <ConfirmDialog
          open={confirm}
          onOpenChange={setConfirm}
          title="불러오기"
          description={<span className="whitespace-pre-line">선택한 작품의 내용으로 바꿔요. 임시 저장하지 않은 변경은 사라져요.</span>}
          confirmLabel="불러오기"
          onConfirm={load}
        />
      </DialogContent>
    </Dialog>
  );
}
