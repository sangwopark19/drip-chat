"use client";

import { useEffect, useState, useTransition } from "react";
import { ArrowLeft, BookOpen, Check, Loader2, Sparkles } from "lucide-react";
import { toast } from "sonner";
import { getMyCharacterDraft, getMyLorebook, listMyCharacterOptions, type MyCharacterOption } from "@/app/(main)/character/actions";
import type { KeywordBook } from "@/db/schema";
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

function CharacterRow({ c, onClick, meta }: { c: MyCharacterOption; onClick: () => void; meta?: string }) {
  const name = c.name.trim() || "이름 없는 캐릭터";
  return (
    <button
      type="button"
      onClick={onClick}
      className="flex w-full items-center gap-3 rounded-xl border border-border/70 px-3 py-2.5 text-left transition hover:bg-accent/50"
    >
      <span className="size-11 shrink-0 overflow-hidden rounded-lg bg-muted">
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
          {meta ? ` · ${meta}` : ""}
        </span>
      </span>
    </button>
  );
}

/** 캐릭터 불러오기: 내 다른 캐릭터 내용으로 폼을 채운다 */
export function LoadCharacterDialog({
  open,
  onOpenChange,
  excludeId,
  onLoad,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  excludeId?: string;
  onLoad: (draft: CharacterDraft) => void;
}) {
  const items = useMyCharacters(open, excludeId);
  const [confirm, setConfirm] = useState<MyCharacterOption | null>(null);
  const [pending, startTransition] = useTransition();

  function load(c: MyCharacterOption) {
    startTransition(async () => {
      const res = await getMyCharacterDraft(c.id);
      if (!res.ok) return void toast.error(res.error);
      onLoad(res.data);
      onOpenChange(false);
      toast.success(`'${c.name.trim() || "이름 없는 캐릭터"}' 내용을 불러왔어요`);
    });
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[88dvh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>캐릭터 불러오기</DialogTitle>
          <DialogDescription>내가 만든 다른 캐릭터의 내용을 그대로 가져와 지금 폼을 채워요.</DialogDescription>
        </DialogHeader>
        {items === null || pending ? (
          <div className="flex justify-center py-12">
            <Loader2 className="size-6 animate-spin text-muted-foreground" />
          </div>
        ) : items.length === 0 ? (
          <p className="flex flex-col items-center gap-2 py-10 text-center text-sm text-muted-foreground">
            <Sparkles className="size-6" />
            불러올 수 있는 다른 캐릭터가 없어요.
          </p>
        ) : (
          <div className="flex flex-col gap-2">
            {items.map((c) => (
              <CharacterRow key={c.id} c={c} onClick={() => setConfirm(c)} />
            ))}
          </div>
        )}
        <ConfirmDialog
          open={Boolean(confirm)}
          onOpenChange={(v) => !v && setConfirm(null)}
          title="지금 내용을 덮어쓸까요?"
          description="불러온 캐릭터 내용으로 모든 탭이 바뀌어요. 저장하지 않은 지금 내용은 사라져요."
          confirmLabel="덮어쓰기"
          destructive
          onConfirm={() => confirm && load(confirm)}
        />
      </DialogContent>
    </Dialog>
  );
}

/** 로어북 불러오기: 내 다른 캐릭터의 로어북 항목을 골라 복사한다 */
export function LorebookImportDialog({
  open,
  onOpenChange,
  excludeId,
  remaining,
  onImport,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  excludeId?: string;
  remaining: number;
  onImport: (books: KeywordBook[]) => void;
}) {
  const items = useMyCharacters(open, excludeId)?.filter((c) => c.lorebookCount > 0) ?? null;
  const [source, setSource] = useState<MyCharacterOption | null>(null);
  const [books, setBooks] = useState<KeywordBook[] | null>(null);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [, startTransition] = useTransition();

  function choose(c: MyCharacterOption) {
    setSource(c);
    setBooks(null);
    setSelected(new Set());
    startTransition(async () => {
      const res = await getMyLorebook(c.id);
      if (!res.ok) {
        toast.error(res.error);
        setSource(null);
        return;
      }
      setBooks(res.data);
    });
  }

  function toggle(id: string) {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else if (next.size >= remaining) toast.info(`로어북은 ${remaining}개 더 넣을 수 있어요`);
      else next.add(id);
      return next;
    });
  }

  function close(v: boolean) {
    onOpenChange(v);
    if (!v) {
      setSource(null);
      setBooks(null);
      setSelected(new Set());
    }
  }

  return (
    <Dialog open={open} onOpenChange={close}>
      <DialogContent className="max-h-[88dvh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-1.5">
            {source && (
              <Button type="button" variant="ghost" size="icon-xs" onClick={() => setSource(null)} aria-label="캐릭터 다시 고르기">
                <ArrowLeft />
              </Button>
            )}
            로어북 불러오기
          </DialogTitle>
          <DialogDescription>
            {source ? `'${source.name.trim() || "이름 없는 캐릭터"}'의 항목 중 가져올 것을 고르세요.` : "로어북을 가져올 내 캐릭터를 고르세요."}
          </DialogDescription>
        </DialogHeader>
        {!source ? (
          items === null ? (
            <div className="flex justify-center py-12">
              <Loader2 className="size-6 animate-spin text-muted-foreground" />
            </div>
          ) : items.length === 0 ? (
            <p className="flex flex-col items-center gap-2 py-10 text-center text-sm text-muted-foreground">
              <BookOpen className="size-6" />
              로어북을 저장한 다른 캐릭터가 없어요.
            </p>
          ) : (
            <div className="flex flex-col gap-2">
              {items.map((c) => (
                <CharacterRow key={c.id} c={c} meta={`로어북 ${c.lorebookCount}개`} onClick={() => choose(c)} />
              ))}
            </div>
          )
        ) : books === null ? (
          <div className="flex justify-center py-12">
            <Loader2 className="size-6 animate-spin text-muted-foreground" />
          </div>
        ) : (
          <div className="flex flex-col gap-2">
            <button
              type="button"
              className="w-fit text-xs text-primary"
              onClick={() =>
                setSelected(selected.size === books.length ? new Set() : new Set(books.slice(0, remaining).map((b) => b.id)))
              }
            >
              {selected.size === books.length ? "모두 해제" : "모두 선택"}
            </button>
            {books.map((b) => {
              const checked = selected.has(b.id);
              return (
                <button
                  key={b.id}
                  type="button"
                  onClick={() => toggle(b.id)}
                  aria-pressed={checked}
                  className={cn(
                    "flex items-start gap-2.5 rounded-xl border px-3 py-2.5 text-left transition",
                    checked ? "border-primary bg-primary/10" : "border-border/70 hover:bg-accent/50",
                  )}
                >
                  <span
                    className={cn(
                      "mt-0.5 flex size-4 shrink-0 items-center justify-center rounded border",
                      checked ? "border-primary bg-primary text-white" : "border-input",
                    )}
                  >
                    {checked && <Check className="size-3" />}
                  </span>
                  <span className="flex min-w-0 flex-col gap-0.5">
                    <span className="truncate text-sm font-medium">
                      {b.title?.trim() || b.keywords.slice(0, 3).join(", ") || "제목 없음"}
                    </span>
                    <span className="line-clamp-2 text-xs text-muted-foreground">{b.content}</span>
                  </span>
                </button>
              );
            })}
          </div>
        )}
        <DialogFooter>
          <Button type="button" variant="ghost" onClick={() => close(false)}>
            취소
          </Button>
          <Button
            type="button"
            disabled={!books || !selected.size}
            onClick={() => {
              onImport((books ?? []).filter((b) => selected.has(b.id)));
              toast.success(`로어북 ${selected.size}개를 가져왔어요`);
              close(false);
            }}
          >
            {selected.size}개 가져오기
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
