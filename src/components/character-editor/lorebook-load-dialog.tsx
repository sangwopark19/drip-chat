"use client";

import { useEffect, useState, useTransition } from "react";
import { BookOpen, Check, ChevronDown, Loader2 } from "lucide-react";
import { toast } from "sonner";
import type { getMyLorebook, listMyCharacterOptions, MyCharacterOption } from "@/app/(main)/character/actions";
import type { KeywordBook } from "@/db/schema";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Progress } from "@/components/ui/progress";
import { relativeTime } from "@/lib/format";
import { cn } from "@/lib/utils";
import { Button } from "./button";

/*
 * 로어북 불러오기 (투킷 2단계 모달): 1단계 내 캐릭터 고르기 → 2단계 가져올 항목 고르기.
 * 서버 액션은 기존 캐릭터·로어북 불러오기와 같은 것(listMyCharacterOptions·getMyLorebook)을 쓴다.
 */

const FILTERS = [
  { value: "all", label: "전체" },
  { value: "published", label: "등록됨" },
  { value: "draft", label: "임시 저장" },
] as const;
type Filter = (typeof FILTERS)[number]["value"];

const nameOf = (c: MyCharacterOption) => c.name.trim() || "이름 없는 캐릭터";

export type LorebookLibrary = { list: typeof listMyCharacterOptions; read: typeof getMyLorebook };

export function LorebookLoadDialog({
  library,
  open,
  onOpenChange,
  excludeId,
  remaining,
  onImport,
}: {
  library: LorebookLibrary;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** 지금 편집 중인 캐릭터 (목록에서 뺀다) */
  excludeId?: string;
  /** 더 넣을 수 있는 로어북 수 */
  remaining: number;
  onImport: (books: KeywordBook[]) => boolean;
}) {
  const [items, setItems] = useState<MyCharacterOption[] | null>(null);
  const [filter, setFilter] = useState<Filter>("all");
  const [step, setStep] = useState<1 | 2>(1);
  const [source, setSource] = useState<MyCharacterOption | null>(null);
  const [books, setBooks] = useState<KeywordBook[] | null>(null);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [loading, startLoading] = useTransition();

  // 처음 열 때 한 번 내 캐릭터 목록을 불러온다.
  useEffect(() => {
    if (!open || items) return;
    let cancelled = false;
    void library.list().then((res) => {
      if (cancelled) return;
      if (!res.ok) {
        toast.error(res.error);
        setItems([]);
      } else setItems(res.data);
    });
    return () => {
      cancelled = true;
    };
  }, [open, items, library]);

  const mine = items?.filter((c) => c.id !== excludeId) ?? null;
  const shown = mine?.filter((c) => filter === "all" || (filter === "published" ? c.status === "published" : c.status !== "published")) ?? null;

  function close(next: boolean) {
    onOpenChange(next);
    if (!next) {
      setStep(1);
      setSource(null);
      setBooks(null);
      setSelected(new Set());
    }
  }

  function goNext() {
    if (!source) return;
    setStep(2);
    setBooks(null);
    setSelected(new Set());
    const id = source.id;
    startLoading(async () => {
      const res = await library.read(id);
      if (!res.ok) {
        toast.error(res.error);
        setStep(1);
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

  const allSelected = Boolean(books?.length) && selected.size === Math.min(books?.length ?? 0, remaining);

  return (
    <Dialog open={open} onOpenChange={close}>
      <DialogContent className="flex max-h-[88dvh] flex-col gap-4 sm:max-w-md">
        <DialogHeader>
          <DialogTitle>로어북 불러오기</DialogTitle>
          <DialogDescription>
            {step === 1
              ? "로어북을 가져올 내 캐릭터를 선택해 주세요"
              : `'${source ? nameOf(source) : ""}'의 로어북 중 가져올 항목을 선택해 주세요`}
          </DialogDescription>
        </DialogHeader>
        <Progress value={step === 1 ? 50 : 100} aria-label={`${step}/2단계`} />

        {step === 1 ? (
          <>
            <div className="flex items-center justify-between gap-2">
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button type="button" variant="outline" size="sm" className="gap-1">
                    {FILTERS.find((f) => f.value === filter)?.label}
                    <ChevronDown />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="start" className="[&_[role=menuitemradio]]:min-h-11">
                  <DropdownMenuRadioGroup value={filter} onValueChange={(v) => setFilter(v as Filter)}>
                    {FILTERS.map((f) => (
                      <DropdownMenuRadioItem key={f.value} value={f.value}>
                        {f.label}
                      </DropdownMenuRadioItem>
                    ))}
                  </DropdownMenuRadioGroup>
                </DropdownMenuContent>
              </DropdownMenu>
              {shown && <span className="text-xs tabular-nums text-muted-foreground">{shown.length}개</span>}
            </div>
            <div className="-mx-1 min-h-40 flex-1 overflow-y-auto px-1">
              {shown === null ? (
                <div className="flex justify-center py-12">
                  <Loader2 className="size-6 animate-spin text-muted-foreground" />
                </div>
              ) : shown.length === 0 ? (
                <p className="flex flex-col items-center gap-2 py-12 text-center text-sm text-muted-foreground">
                  <BookOpen className="size-6" />
                  불러올 수 있는 캐릭터가 없어요
                </p>
              ) : (
                <div className="flex flex-col gap-2" data-track-mask>
                  {shown.map((c) => {
                    const active = source?.id === c.id;
                    return (
                      <button
                        key={c.id}
                        type="button"
                        onClick={() => setSource(c)}
                        aria-pressed={active}
                        className={cn(
                          "flex w-full items-center gap-3 rounded-xl border px-3 py-2.5 text-left transition-colors",
                          active ? "border-primary bg-primary/10" : "border-border/70 hover:bg-accent/50",
                        )}
                      >
                        <span className="size-11 shrink-0 overflow-hidden rounded-lg bg-muted">
                          {c.imageUrl ? (
                            // eslint-disable-next-line @next/next/no-img-element
                            <img src={c.imageUrl} alt="" className="size-full object-cover" />
                          ) : (
                            <span className="flex size-full items-center justify-center text-sm font-bold text-muted-foreground">
                              {nameOf(c).slice(0, 1)}
                            </span>
                          )}
                        </span>
                        <span className="flex min-w-0 flex-1 flex-col">
                          <span className="truncate text-sm font-medium">{nameOf(c)}</span>
                          <span className="text-xs text-muted-foreground">
                            {c.status === "published" ? "등록됨" : "임시 저장"} · 로어북 {c.lorebookCount}개 · {relativeTime(c.updatedAt)}
                          </span>
                        </span>
                        {active && <Check className="size-4 shrink-0 text-primary" />}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
            <DialogFooter>
              <Button type="button" onClick={goNext} disabled={!source} className="h-11 w-full sm:w-auto">
                다음
              </Button>
            </DialogFooter>
          </>
        ) : (
          <>
            <div className="-mx-1 min-h-40 flex-1 overflow-y-auto px-1">
              {books === null || loading ? (
                <div className="flex justify-center py-12">
                  <Loader2 className="size-6 animate-spin text-muted-foreground" />
                </div>
              ) : books.length === 0 ? (
                <p className="flex flex-col items-center gap-2 py-12 text-center text-sm text-muted-foreground">
                  <BookOpen className="size-6" />이 캐릭터에는 저장된 로어북이 없어요
                </p>
              ) : (
                <div className="flex flex-col gap-2">
                  <button
                    type="button"
                    className="min-h-11 w-fit pr-3 text-left text-[13px] font-medium text-primary"
                    onClick={() => setSelected(allSelected ? new Set() : new Set(books.slice(0, remaining).map((b) => b.id)))}
                  >
                    {allSelected ? "모두 해제" : "모두 선택"}
                  </button>
                  {books.map((b, i) => {
                    const checked = selected.has(b.id);
                    return (
                      <button
                        key={b.id}
                        type="button"
                        data-track-mask
                        onClick={() => toggle(b.id)}
                        aria-pressed={checked}
                        className={cn(
                          "flex items-start gap-2.5 rounded-xl border px-3 py-2.5 text-left transition-colors",
                          checked ? "border-primary bg-primary/10" : "border-border/70 hover:bg-accent/50",
                        )}
                      >
                        <span
                          className={cn(
                            "mt-0.5 flex size-4 shrink-0 items-center justify-center rounded border",
                            checked ? "border-primary bg-primary text-primary-foreground" : "border-input",
                          )}
                        >
                          {checked && <Check className="size-3" />}
                        </span>
                        <span className="flex min-w-0 flex-col gap-0.5">
                          <span className="truncate text-sm font-medium">{b.title?.trim() || `로어북 ${i + 1}`}</span>
                          {b.keywords.length > 0 && (
                            <span className="truncate text-xs text-primary/90">{b.keywords.map((k) => `#${k}`).join(" ")}</span>
                          )}
                          <span className="line-clamp-2 text-xs text-muted-foreground">{b.content}</span>
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
            <DialogFooter className="flex-row gap-2">
              <Button type="button" variant="outline" onClick={() => setStep(1)} className="h-11 flex-1 sm:flex-none">
                이전
              </Button>
              <Button
                type="button"
                disabled={!books || selected.size === 0}
                className="h-11 flex-1 sm:flex-none"
                onClick={() => {
                  const picked = (books ?? []).filter((b) => selected.has(b.id));
                  if (onImport(picked)) close(false);
                }}
              >
                {selected.size ? `${selected.size}개 불러오기` : "불러오기"}
              </Button>
            </DialogFooter>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}
