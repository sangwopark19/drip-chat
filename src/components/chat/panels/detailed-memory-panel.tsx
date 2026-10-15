"use client";

import { useCallback, useEffect, useState, useTransition } from "react";
import Link from "next/link";
import { BrainCircuit, Loader2, Pencil, RefreshCw, Search, Sparkles, Trash2 } from "lucide-react";
import { toast } from "sonner";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import {
  deleteMemory,
  getAppliedMemories,
  listMemories,
  resummarizeMemoryItem,
  setDetailedMemory,
  updateMemory,
  type MemoryItem,
} from "@/app/(main)/chat/memory-actions";
import { memoryExtraCost } from "@/lib/chat/pricing";
import { MEMORY_SORTS, type MemorySort } from "@/lib/chat/options";
import { MEMORY_CHUNK_MESSAGES, MEMORY_CHUNKS_BASE, MEMORY_CHUNKS_MAX, POINT_NAME } from "@/lib/config";
import { formatDate } from "@/lib/format";
import { Segmented, SettingRow, SwitchRow } from "../settings-fields";
import type { RoomState } from "../types";

const CHUNK_OPTIONS = Array.from({ length: (MEMORY_CHUNKS_MAX - MEMORY_CHUNKS_BASE) / 5 + 1 }, (_, i) => MEMORY_CHUNKS_BASE + i * 5);

/** 세부기억: 과거 대화 요약 조각을 답변마다 관련도 순으로 불러온다 (메모리+ 이용권) */
export function DetailedMemoryPanel({
  open,
  onOpenChange,
  room,
  patchRoom,
  hasPass,
  readOnly,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  room: RoomState;
  patchRoom: (patch: Partial<RoomState>, opts?: { local?: boolean }) => void;
  hasPass: boolean;
  readOnly: boolean;
}) {
  const [tab, setTab] = useState<"applied" | "all">("all");
  const [items, setItems] = useState<MemoryItem[] | null>(null);
  const [total, setTotal] = useState(0);
  const [applied, setApplied] = useState<MemoryItem[] | null>(null);
  const [query, setQuery] = useState("");
  const [sort, setSort] = useState<MemorySort>("latest");
  const [toggling, setToggling] = useState(false);
  const [backfilling, setBackfilling] = useState(false);

  const load = useCallback(
    async (q: string, s: MemorySort) => {
      const res = await listMemories(room.id, { query: q, sort: s });
      if (!res.ok) return void toast.error(res.error);
      setItems(res.data.items);
      setTotal(res.data.total);
    },
    [room.id],
  );

  useEffect(() => {
    if (!open || !hasPass) return;
    const t = setTimeout(() => void load(query, sort), query ? 300 : 0);
    return () => clearTimeout(t);
  }, [open, hasPass, query, sort, load]);

  useEffect(() => {
    if (!open || !hasPass || tab !== "applied") return;
    let alive = true;
    getAppliedMemories(room.id).then((res) => {
      if (!alive) return;
      if (res.ok) setApplied(res.data);
      else toast.error(res.error);
    });
    return () => {
      alive = false;
    };
  }, [open, hasPass, tab, room.id]);

  const toggle = async (enabled: boolean) => {
    setToggling(true);
    try {
      const res = await setDetailedMemory(room.id, enabled);
      if (!res.ok) return void toast.error(res.error);
      patchRoom({ detailedMemory: enabled }, { local: true });
      if (res.data.backfilling) {
        setBackfilling(true);
        toast.success("세부기억을 켰어요. 지금까지의 대화를 기억으로 정리하고 있어요.");
      }
    } finally {
      setToggling(false);
    }
  };

  const extra = memoryExtraCost(room.memoryChunks);
  const replace = (next: MemoryItem) => {
    setItems((list) => list?.map((m) => (m.id === next.id ? next : m)) ?? list);
    setApplied((list) => list?.map((m) => (m.id === next.id ? next : m)) ?? list);
  };
  const remove = (id: string) => {
    setItems((list) => list?.filter((m) => m.id !== id) ?? list);
    setApplied((list) => list?.filter((m) => m.id !== id) ?? list);
    setTotal((t) => Math.max(0, t - 1));
  };

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent className="w-full overflow-y-auto sm:max-w-md">
        <SheetHeader>
          <SheetTitle className="flex items-center gap-2">
            <BrainCircuit className="size-4 text-primary" /> 세부기억
          </SheetTitle>
          <SheetDescription>
            대화를 {MEMORY_CHUNK_MESSAGES}개씩 요약해 기억 조각으로 남기고, 기억 범위 밖의 오래된 대화에서 지금 장면과 관련된 조각을 골라 함께 참고해요.
          </SheetDescription>
        </SheetHeader>

        <div className="flex flex-col gap-5 px-4 pb-8">
          {!hasPass ? (
            <div className="flex flex-col items-center gap-3 rounded-2xl border border-primary/30 bg-primary/5 px-5 py-8 text-center">
              <Sparkles className="size-6 text-primary" />
              <p className="text-sm font-semibold">메모리+ 이용권이 필요해요</p>
              <p className="text-xs leading-relaxed text-muted-foreground">
                이용권에 기억 조각 {MEMORY_CHUNKS_BASE}개 불러오기가 포함돼요. 더 많이 불러오면 5개마다 메시지당 추가 {POINT_NAME}이 차감돼요.
              </p>
              <Button asChild className="bg-brand text-white">
                <Link href="/store?tab=pass">이용권 보러 가기</Link>
              </Button>
            </div>
          ) : (
            <>
              <SwitchRow
                id="detailed-memory"
                label="세부기억 사용"
                hint={backfilling ? "지금까지의 대화를 기억 조각으로 정리하는 중이에요. 잠시 후 목록을 새로고침해 주세요." : undefined}
                checked={room.detailedMemory}
                disabled={toggling || readOnly}
                onCheckedChange={toggle}
              />
              <SettingRow
                label="한 번에 불러올 기억 조각"
                hint={
                  extra > 0
                    ? `${MEMORY_CHUNKS_BASE}개를 넘겨 메시지마다 ${extra}${POINT_NAME}이 더해져요.`
                    : `${MEMORY_CHUNKS_BASE}개까지는 이용권에 포함돼요.`
                }
              >
                <Segmented
                  label="불러올 조각 수"
                  value={String(room.memoryChunks)}
                  disabled={readOnly}
                  options={CHUNK_OPTIONS.map((n) => ({
                    value: String(n),
                    label: (
                      <span className="flex flex-col leading-tight">
                        {n}개
                        {memoryExtraCost(n) > 0 && <span className="text-[10px] opacity-70">+{memoryExtraCost(n)}</span>}
                      </span>
                    ),
                  }))}
                  onChange={(v) => patchRoom({ memoryChunks: Number(v) })}
                />
              </SettingRow>

              {room.messageCount < MEMORY_CHUNK_MESSAGES && total === 0 && (
                <p className="rounded-lg bg-muted px-3 py-2 text-xs leading-relaxed text-muted-foreground">
                  대화가 {MEMORY_CHUNK_MESSAGES}개 이상 쌓이면 첫 기억 조각이 만들어져요. (지금 {room.messageCount}개)
                </p>
              )}

              <Tabs value={tab} onValueChange={(v) => setTab(v as "applied" | "all")}>
                <TabsList className="w-full">
                  <TabsTrigger value="all" className="flex-1">
                    전체 기억 {total > 0 && `(${total})`}
                  </TabsTrigger>
                  <TabsTrigger value="applied" className="flex-1">
                    방금 적용된 기억
                  </TabsTrigger>
                </TabsList>
                <TabsContent value="all" className="flex flex-col gap-3">
                  <div className="flex gap-2">
                    <div className="relative flex-1">
                      <Search className="absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground" />
                      <Input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="기억 검색" className="pl-8" maxLength={100} />
                    </div>
                    <Select value={sort} onValueChange={(v) => setSort(v as MemorySort)}>
                      <SelectTrigger className="w-28" aria-label="정렬">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {MEMORY_SORTS.map((s) => (
                          <SelectItem key={s.value} value={s.value} disabled={s.value === "relevance" && !query.trim()}>
                            {s.label}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    <Button size="icon" variant="ghost" aria-label="새로고침" onClick={() => load(query, sort)}>
                      <RefreshCw />
                    </Button>
                  </div>
                  {sort === "relevance" && !query.trim() && <p className="text-xs text-muted-foreground">관련도순은 검색어를 넣으면 적용돼요.</p>}
                  <MemoryList items={items} roomId={room.id} readOnly={readOnly} onChange={replace} onRemove={remove} emptyText={query ? "검색 결과가 없어요" : "아직 기억 조각이 없어요"} />
                </TabsContent>
                <TabsContent value="applied" className="flex flex-col gap-3">
                  <p className="text-xs text-muted-foreground">마지막 답변을 쓸 때 함께 참고한 기억이에요.</p>
                  <MemoryList
                    items={applied}
                    roomId={room.id}
                    readOnly={readOnly}
                    onChange={replace}
                    onRemove={remove}
                    emptyText="마지막 답변에 불러온 기억이 없어요. 대화가 기억 범위를 넘어서면 오래된 기억을 불러와요."
                  />
                </TabsContent>
              </Tabs>
            </>
          )}
        </div>
      </SheetContent>
    </Sheet>
  );
}

function MemoryList({
  items,
  roomId,
  readOnly,
  onChange,
  onRemove,
  emptyText,
}: {
  items: MemoryItem[] | null;
  roomId: string;
  readOnly: boolean;
  onChange: (m: MemoryItem) => void;
  onRemove: (id: string) => void;
  emptyText: string;
}) {
  if (items === null) {
    return (
      <div className="flex flex-col gap-2">
        <Skeleton className="h-20 w-full rounded-xl" />
        <Skeleton className="h-20 w-full rounded-xl" />
      </div>
    );
  }
  if (!items.length) return <p className="rounded-xl border border-dashed px-4 py-8 text-center text-xs text-muted-foreground">{emptyText}</p>;
  return (
    <ul className="flex flex-col gap-2">
      {items.map((m) => (
        <MemoryCard key={m.id} memory={m} roomId={roomId} readOnly={readOnly} onChange={onChange} onRemove={onRemove} />
      ))}
    </ul>
  );
}

function MemoryCard({
  memory,
  roomId,
  readOnly,
  onChange,
  onRemove,
}: {
  memory: MemoryItem;
  roomId: string;
  readOnly: boolean;
  onChange: (m: MemoryItem) => void;
  onRemove: (id: string) => void;
}) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(memory.content);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [busy, setBusy] = useState<"resummarize" | null>(null);
  const [pending, startTransition] = useTransition();

  const save = () =>
    startTransition(async () => {
      const res = await updateMemory(roomId, memory.id, draft);
      if (!res.ok) return void toast.error(res.error);
      onChange({ ...memory, content: draft.trim() });
      setEditing(false);
      toast.success("기억을 고쳤어요");
    });

  const resummarize = async () => {
    setBusy("resummarize");
    try {
      const res = await resummarizeMemoryItem(roomId, memory.id);
      if (!res.ok) return void toast.error(res.error);
      onChange({ ...memory, content: res.data.content });
      toast.success("이 구간을 다시 요약했어요");
    } finally {
      setBusy(null);
    }
  };

  const remove = () =>
    startTransition(async () => {
      const res = await deleteMemory(roomId, memory.id);
      if (!res.ok) return void toast.error(res.error);
      onRemove(memory.id);
    });

  return (
    <li className="flex flex-col gap-2 rounded-xl border border-border/70 bg-card px-3.5 py-3">
      <p className="text-[11px] text-muted-foreground">
        {formatDate(memory.startAt)} ~ {formatDate(memory.endAt)}
      </p>
      {editing ? (
        <>
          <Textarea value={draft} onChange={(e) => setDraft(e.target.value.slice(0, 1200))} className="min-h-28 text-sm" />
          <div className="flex justify-end gap-2">
            <Button size="sm" variant="ghost" onClick={() => setEditing(false)}>
              취소
            </Button>
            <Button size="sm" disabled={pending || !draft.trim()} onClick={save}>
              저장
            </Button>
          </div>
        </>
      ) : (
        <p className="whitespace-pre-wrap text-sm leading-relaxed">{memory.content}</p>
      )}
      {!editing && !readOnly && (
        <div className="flex justify-end gap-1">
          <Button size="sm" variant="ghost" onClick={resummarize} disabled={busy !== null}>
            {busy === "resummarize" ? <Loader2 className="animate-spin" /> : <RefreshCw />} 다시 요약
          </Button>
          <Button
            size="sm"
            variant="ghost"
            onClick={() => {
              setDraft(memory.content);
              setEditing(true);
            }}
          >
            <Pencil /> 수정
          </Button>
          <Button size="sm" variant="ghost" className="text-destructive" onClick={() => setConfirmDelete(true)}>
            <Trash2 /> 삭제
          </Button>
        </div>
      )}
      <AlertDialog open={confirmDelete} onOpenChange={setConfirmDelete}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>이 기억을 지울까요?</AlertDialogTitle>
            <AlertDialogDescription>지운 기억은 앞으로 답변에 불러오지 않아요. 되돌릴 수 없어요.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>취소</AlertDialogCancel>
            <AlertDialogAction variant="destructive" onClick={remove}>
              삭제
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </li>
  );
}
