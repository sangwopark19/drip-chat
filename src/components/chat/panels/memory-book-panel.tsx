"use client";

import { useEffect, useState, useTransition } from "react";
import { BookOpen, Info, Loader2, Pencil, Sparkles } from "lucide-react";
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
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Skeleton } from "@/components/ui/skeleton";
import { Textarea } from "@/components/ui/textarea";
import { getMemoryBook, saveMemoryBook, summarizeMemoryBookNow } from "@/app/(main)/chat/memory-actions";
import { MEMORY_BOOK_INTERVAL, MEMORY_BOOK_MAX } from "@/lib/config";
import { SwitchRow } from "../settings-fields";

/** 메모리북: 대화를 자동 요약한 장기 기억. 내용 보기·수정, 자동 요약 토글, 지금 요약 */
export function MemoryBookPanel({
  open,
  onOpenChange,
  roomId,
  auto,
  onAutoChange,
  messageCount,
  readOnly,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  roomId: string;
  auto: boolean;
  onAutoChange: (v: boolean) => void;
  messageCount: number;
  readOnly: boolean;
}) {
  const [text, setText] = useState<string | null>(null);
  const [draft, setDraft] = useState("");
  const [editing, setEditing] = useState(false);
  const [confirmCancel, setConfirmCancel] = useState(false);
  const [pending, startTransition] = useTransition();
  const [summarizing, setSummarizing] = useState(false);

  useEffect(() => {
    if (!open) return;
    let alive = true;
    getMemoryBook(roomId).then((res) => {
      if (!alive) return;
      if (res.ok) setText(res.data.memoryBook);
      else toast.error(res.error);
    });
    return () => {
      alive = false;
    };
  }, [open, roomId]);

  const close = (o: boolean) => {
    if (!o && editing && draft !== (text ?? "")) return setConfirmCancel(true);
    if (!o) setEditing(false);
    onOpenChange(o);
  };

  const save = () =>
    startTransition(async () => {
      const res = await saveMemoryBook(roomId, draft);
      if (!res.ok) return void toast.error(res.error);
      setText(draft.trim());
      setEditing(false);
      toast.success("메모리북을 저장했어요");
    });

  const summarize = async () => {
    setSummarizing(true);
    try {
      const res = await summarizeMemoryBookNow(roomId);
      if (!res.ok) return void toast.error(res.error);
      setText(res.data.memoryBook);
      toast[res.data.updated ? "success" : "message"](res.data.updated ? "최근 대화를 메모리북에 정리했어요" : "새로 정리할 대화가 없어요");
    } finally {
      setSummarizing(false);
    }
  };

  const empty = text !== null && !text.trim();

  return (
    <>
      <Sheet open={open} onOpenChange={close}>
        <SheetContent className="w-full overflow-y-auto sm:max-w-md">
          <SheetHeader>
            <SheetTitle className="flex items-center gap-2">
              <BookOpen className="size-4 text-primary" /> 메모리북
            </SheetTitle>
            <SheetDescription>
              오래된 대화를 줄거리로 정리해 두고, 답변할 때마다 함께 참고해요. 대화가 {MEMORY_BOOK_INTERVAL}개 쌓일 때마다 자동으로 다시 정리해요.
            </SheetDescription>
          </SheetHeader>
          <div className="flex flex-col gap-4 px-4 pb-8">
            <SwitchRow
              id="memory-auto"
              label="대화 자동 요약"
              hint="끄면 지금 내용을 그대로 유지하고, 직접 고치거나 '지금 요약'으로만 바뀌어요."
              checked={auto}
              disabled={readOnly}
              onCheckedChange={onAutoChange}
            />

            {text === null ? (
              <Skeleton className="h-48 w-full rounded-xl" />
            ) : editing ? (
              <div className="flex flex-col gap-2">
                <Textarea
                  value={draft}
                  onChange={(e) => setDraft(e.target.value.slice(0, MEMORY_BOOK_MAX))}
                  className="min-h-72 text-sm leading-relaxed"
                  placeholder="- 두 사람은 비 오는 날 처음 만났다"
                />
                <p className="text-right text-xs text-muted-foreground">
                  {draft.length.toLocaleString()} / {MEMORY_BOOK_MAX.toLocaleString()}
                </p>
                <p className="flex items-start gap-2 rounded-lg bg-muted px-3 py-2 text-xs leading-relaxed text-muted-foreground">
                  <Info className="mt-0.5 size-3.5 shrink-0" />
                  &lsquo;- &rsquo;로 시작하는 짧은 문장 형식을 유지해 주세요. 형식을 크게 바꾸면 다음 자동 요약의 품질이 떨어질 수 있어요.
                </p>
                <div className="flex justify-end gap-2">
                  <Button variant="ghost" onClick={() => (draft !== text ? setConfirmCancel(true) : setEditing(false))}>
                    취소
                  </Button>
                  <Button onClick={save} disabled={pending}>
                    저장
                  </Button>
                </div>
              </div>
            ) : empty ? (
              <div className="flex flex-col items-center gap-2 rounded-2xl border border-dashed px-6 py-10 text-center">
                <BookOpen className="size-6 text-muted-foreground" />
                <p className="text-sm font-medium">아직 정리된 기억이 없어요</p>
                <p className="text-xs leading-relaxed text-muted-foreground">
                  {messageCount < MEMORY_BOOK_INTERVAL
                    ? `대화가 ${MEMORY_BOOK_INTERVAL}개쯤 쌓이면 자동으로 정리돼요. (지금 ${messageCount}개)`
                    : "'지금 요약'을 누르거나 직접 적어 둘 수 있어요."}
                </p>
              </div>
            ) : (
              <div className="whitespace-pre-wrap rounded-2xl border border-border/70 bg-card px-4 py-3 text-sm leading-relaxed">{text}</div>
            )}

            {!editing && !readOnly && text !== null && (
              <div className="flex flex-wrap gap-2">
                <Button variant="secondary" onClick={summarize} disabled={summarizing || messageCount === 0}>
                  {summarizing ? <Loader2 className="animate-spin" /> : <Sparkles />} 지금 요약
                </Button>
                <Button
                  variant="secondary"
                  onClick={() => {
                    setDraft(text);
                    setEditing(true);
                  }}
                >
                  <Pencil /> 직접 수정
                </Button>
              </div>
            )}
            <p className="text-xs leading-relaxed text-muted-foreground">
              대화를 되감거나 과거 시점에서 분기하면 메모리북에 이미 정리된 내용과 대화가 어긋날 수 있어요. 필요하면 직접 고쳐 주세요.
            </p>
          </div>
        </SheetContent>
      </Sheet>

      <AlertDialog open={confirmCancel} onOpenChange={setConfirmCancel}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>수정을 취소할까요?</AlertDialogTitle>
            <AlertDialogDescription>지금까지 고친 내용은 저장되지 않아요.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>계속 수정</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                setEditing(false);
                setDraft("");
              }}
            >
              수정 취소
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
