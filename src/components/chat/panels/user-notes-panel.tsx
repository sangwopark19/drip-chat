"use client";

import { useState, useTransition } from "react";
import { ArrowLeft, Loader2, NotebookPen, Pencil, Plus, Sparkles, Trash2 } from "lucide-react";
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
import { Label } from "@/components/ui/label";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Separator } from "@/components/ui/separator";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { deleteUserNote, saveUserNote, summarizeRoomForNote } from "@/app/(main)/chat/note-actions";
import { POINT_NAME, USER_NOTE_EXTEND_COST, USER_NOTE_EXTENDED_MAX, USER_NOTE_MAX, USER_NOTE_TITLE_MAX, USER_NOTES_MAX } from "@/lib/config";
import { cn } from "@/lib/utils";
import { Segmented } from "../settings-fields";
import type { RoomState, UserNoteItem } from "../types";

type Draft = { id?: string; title: string; content: string; extended: boolean; scope: "character" | "common" };

/**
 * 유저노트 라이브러리: 이 캐릭터 전용·공용 노트를 만들어 두고 방마다 하나를 골라 적용한다.
 * 라이브러리 노트를 고르지 않으면 "이 방 전용 메모"를 쓴다.
 */
export function UserNotesPanel({
  open,
  onOpenChange,
  room,
  patchRoom,
  characterId,
  characterName,
  notes,
  setNotes,
  readOnly,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  room: RoomState;
  patchRoom: (patch: Partial<RoomState>) => void;
  characterId: string;
  characterName: string;
  notes: UserNoteItem[];
  setNotes: (updater: (notes: UserNoteItem[]) => UserNoteItem[]) => void;
  readOnly: boolean;
}) {
  const [draft, setDraft] = useState<Draft | null>(null);
  const [memo, setMemo] = useState(room.userNote);
  const [confirmExtend, setConfirmExtend] = useState<"on" | "off" | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<UserNoteItem | null>(null);
  const [summarizing, setSummarizing] = useState(false);
  const [pending, startTransition] = useTransition();

  const max = draft?.extended ? USER_NOTE_EXTENDED_MAX : USER_NOTE_MAX;
  const sorted = [...notes].sort((a, b) => Number(Boolean(b.characterId)) - Number(Boolean(a.characterId)) || b.updatedAt.localeCompare(a.updatedAt));

  const startNew = () => {
    if (notes.length >= USER_NOTES_MAX) return void toast.error(`유저노트는 ${USER_NOTES_MAX}개까지 만들 수 있어요`);
    setDraft({ title: "", content: "", extended: false, scope: "character" });
  };

  const save = () => {
    if (!draft) return;
    startTransition(async () => {
      const res = await saveUserNote({
        id: draft.id,
        characterId: draft.scope === "character" ? characterId : null,
        title: draft.title,
        content: draft.content,
        extended: draft.extended,
      });
      if (!res.ok) return void toast.error(res.error);
      const saved = res.data;
      setNotes((list) => (list.some((n) => n.id === saved.id) ? list.map((n) => (n.id === saved.id ? saved : n)) : [saved, ...list]));
      if (draft.extended && !saved.extended) toast.message(`${USER_NOTE_MAX.toLocaleString()}자 이하라 확장을 해제했어요`);
      else toast.success("유저노트를 저장했어요");
      // 새로 만든 노트는 바로 이 방에 적용한다.
      if (!draft.id && !readOnly) patchRoom({ userNoteId: saved.id });
      setDraft(null);
    });
  };

  const remove = (note: UserNoteItem) =>
    startTransition(async () => {
      const res = await deleteUserNote(note.id);
      if (!res.ok) return void toast.error(res.error);
      setNotes((list) => list.filter((n) => n.id !== note.id));
      if (room.userNoteId === note.id) patchRoom({ userNoteId: null });
      toast.success("유저노트를 지웠어요");
    });

  const summarize = async () => {
    if (!draft) return;
    setSummarizing(true);
    try {
      const res = await summarizeRoomForNote(room.id, draft.extended);
      if (!res.ok) return void toast.error(res.error);
      setDraft((d) => (d ? { ...d, content: res.data.text.slice(0, d.extended ? USER_NOTE_EXTENDED_MAX : USER_NOTE_MAX) } : d));
      toast.success("지금까지의 대화를 요약해 채웠어요. 확인 후 저장해 주세요.");
    } finally {
      setSummarizing(false);
    }
  };

  const toggleExtend = (on: boolean) => {
    if (!draft) return;
    if (on) return setConfirmExtend("on");
    if (draft.content.length > USER_NOTE_MAX) return setConfirmExtend("off");
    setDraft({ ...draft, extended: false });
  };

  return (
    <>
      <Sheet
        open={open}
        onOpenChange={(o) => {
          if (!o) setDraft(null);
          onOpenChange(o);
        }}
      >
        <SheetContent className="w-full overflow-y-auto sm:max-w-md">
          <SheetHeader>
            <SheetTitle className="flex items-center gap-2">
              <NotebookPen className="size-4 text-primary" /> 유저노트
            </SheetTitle>
            <SheetDescription>
              캐릭터가 매 답변마다 반드시 참고할 메모예요. 세계관 추가 설정, 관계, 기억해야 할 사실을 적어 보세요. 답변 분량은 노트가 아니라
              채팅 설정의 답변 길이를 따라요.
            </SheetDescription>
          </SheetHeader>

          {draft ? (
            <div className="flex flex-col gap-4 px-4 pb-8">
              <Button variant="ghost" size="sm" className="w-fit" onClick={() => setDraft(null)}>
                <ArrowLeft /> 목록으로
              </Button>
              <div className="flex flex-col gap-2">
                <Label htmlFor="note-title">제목</Label>
                <Input
                  id="note-title"
                  value={draft.title}
                  maxLength={USER_NOTE_TITLE_MAX}
                  onChange={(e) => setDraft({ ...draft, title: e.target.value })}
                  placeholder="예) 왕국 설정"
                />
                <p className="text-xs text-muted-foreground">제목은 목록에서 구분할 때만 쓰고 캐릭터에게는 전달하지 않아요.</p>
              </div>
              <div className="flex flex-col gap-2">
                <Label>쓸 곳</Label>
                <Segmented
                  label="쓸 곳"
                  value={draft.scope}
                  options={[
                    { value: "character", label: `${characterName} 전용` },
                    { value: "common", label: "모든 캐릭터 공용" },
                  ]}
                  onChange={(v) => setDraft({ ...draft, scope: v as Draft["scope"] })}
                />
              </div>
              <div className="flex flex-col gap-2">
                <div className="flex items-center justify-between">
                  <Label htmlFor="note-content">내용</Label>
                  <Button size="sm" variant="ghost" onClick={summarize} disabled={summarizing || room.messageCount < 2}>
                    {summarizing ? <Loader2 className="animate-spin" /> : <Sparkles />} 대화 요약으로 작성
                  </Button>
                </div>
                <Textarea
                  id="note-content"
                  value={draft.content}
                  onChange={(e) => setDraft({ ...draft, content: e.target.value.slice(0, max) })}
                  className="min-h-56 text-sm"
                  placeholder="예) {{user}}는 사실 왕국의 잃어버린 왕자다. 아직 아무도 모른다."
                />
                <p className={cn("text-right text-xs text-muted-foreground", draft.content.length >= max && "text-amber-400")}>
                  {draft.content.length.toLocaleString()} / {max.toLocaleString()}
                </p>
              </div>
              <div className="flex items-start justify-between gap-4 rounded-xl border border-border/70 px-3.5 py-3">
                <div className="flex flex-col gap-0.5">
                  <Label htmlFor="note-extended" className="text-sm font-medium">
                    {USER_NOTE_EXTENDED_MAX.toLocaleString()}자로 확장
                  </Label>
                  <p className="text-xs leading-relaxed text-muted-foreground">
                    이 노트를 적용한 방에서는 메시지마다 {USER_NOTE_EXTEND_COST}
                    {POINT_NAME}이 더해져요. {USER_NOTE_MAX.toLocaleString()}자 이하로 저장하면 자동으로 해제돼요.
                  </p>
                </div>
                <Switch id="note-extended" checked={draft.extended} onCheckedChange={toggleExtend} />
              </div>
              <div className="flex justify-end gap-2">
                <Button variant="ghost" onClick={() => setDraft(null)}>
                  취소
                </Button>
                <Button onClick={save} disabled={pending || !draft.title.trim() || !draft.content.trim()}>
                  저장
                </Button>
              </div>
            </div>
          ) : (
            <div className="flex flex-col gap-4 px-4 pb-8">
              <div className="flex items-center justify-between">
                <p className="text-sm font-medium">
                  내 유저노트 <span className="text-xs text-muted-foreground">({notes.length}/{USER_NOTES_MAX})</span>
                </p>
                <Button size="sm" variant="secondary" onClick={startNew}>
                  <Plus /> 새 노트
                </Button>
              </div>
              <RadioGroup
                value={room.userNoteId ?? ""}
                disabled={readOnly}
                onValueChange={(v) => patchRoom({ userNoteId: v || null })}
                className="gap-1.5"
              >
                <label className="flex cursor-pointer items-start gap-3 rounded-xl border border-border/70 p-3 hover:bg-accent/50">
                  <RadioGroupItem value="" className="mt-0.5" />
                  <div className="text-sm">
                    <p className="font-medium">선택 안 함</p>
                    <p className="text-xs text-muted-foreground">아래 &lsquo;이 방 전용 메모&rsquo;를 적용해요.</p>
                  </div>
                </label>
                {sorted.map((n) => (
                  <div key={n.id} className="flex items-start gap-3 rounded-xl border border-border/70 p-3 hover:bg-accent/50">
                    <RadioGroupItem value={n.id} id={`note-${n.id}`} className="mt-0.5" />
                    <label htmlFor={`note-${n.id}`} className="min-w-0 flex-1 cursor-pointer text-sm">
                      <p className="flex flex-wrap items-center gap-1.5 font-medium">
                        <span className="truncate">{n.title}</span>
                        <span className="rounded bg-muted px-1.5 py-px text-[10px] font-normal text-muted-foreground">
                          {n.characterId ? "이 캐릭터" : "공용"}
                        </span>
                        {n.extended && <span className="rounded bg-primary/15 px-1.5 py-px text-[10px] text-primary">확장 +{USER_NOTE_EXTEND_COST}</span>}
                        {room.userNoteId === n.id && <span className="text-[10px] text-primary">적용 중</span>}
                      </p>
                      <p className="line-clamp-2 text-xs text-muted-foreground">{n.content}</p>
                    </label>
                    <div className="flex shrink-0">
                      <Button
                        size="icon-sm"
                        variant="ghost"
                        aria-label="수정"
                        onClick={() =>
                          setDraft({ id: n.id, title: n.title, content: n.content, extended: n.extended, scope: n.characterId ? "character" : "common" })
                        }
                      >
                        <Pencil />
                      </Button>
                      <Button size="icon-sm" variant="ghost" aria-label="삭제" className="text-destructive" onClick={() => setConfirmDelete(n)}>
                        <Trash2 />
                      </Button>
                    </div>
                  </div>
                ))}
              </RadioGroup>

              <Separator />
              <div className="flex flex-col gap-2">
                <p className="text-sm font-medium">이 방 전용 메모</p>
                <p className="text-xs text-muted-foreground">라이브러리 노트를 고르지 않았을 때 이 대화방에서만 쓰는 메모예요.</p>
                <Textarea
                  value={memo}
                  disabled={readOnly}
                  onChange={(e) => setMemo(e.target.value.slice(0, USER_NOTE_MAX))}
                  className="min-h-32 text-sm"
                  placeholder="이 방에서만 기억할 내용을 적어 보세요"
                />
                <div className="flex items-center justify-between">
                  <span className="text-xs text-muted-foreground">
                    {memo.length.toLocaleString()} / {USER_NOTE_MAX.toLocaleString()}
                  </span>
                  <Button size="sm" disabled={readOnly || memo === room.userNote} onClick={() => patchRoom({ userNote: memo })}>
                    메모 저장
                  </Button>
                </div>
              </div>
            </div>
          )}
        </SheetContent>
      </Sheet>

      <AlertDialog open={confirmExtend !== null} onOpenChange={(o) => !o && setConfirmExtend(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{confirmExtend === "on" ? "유저노트를 확장할까요?" : "확장을 해제할까요?"}</AlertDialogTitle>
            <AlertDialogDescription>
              {confirmExtend === "on"
                ? `${USER_NOTE_EXTENDED_MAX.toLocaleString()}자까지 쓸 수 있고, 이 노트를 적용한 방에서는 메시지마다 ${USER_NOTE_EXTEND_COST}${POINT_NAME}이 더 차감돼요.`
                : `${USER_NOTE_MAX.toLocaleString()}자를 넘는 내용(${((draft?.content.length ?? 0) - USER_NOTE_MAX).toLocaleString()}자)은 잘려서 사라져요.`}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>취소</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                setDraft((d) =>
                  d ? (confirmExtend === "on" ? { ...d, extended: true } : { ...d, extended: false, content: d.content.slice(0, USER_NOTE_MAX) }) : d,
                );
                setConfirmExtend(null);
              }}
            >
              {confirmExtend === "on" ? "확장하기" : "잘라서 해제"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog open={confirmDelete !== null} onOpenChange={(o) => !o && setConfirmDelete(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>&lsquo;{confirmDelete?.title}&rsquo; 노트를 지울까요?</AlertDialogTitle>
            <AlertDialogDescription>이 노트를 적용한 모든 대화방에서 함께 해제돼요. 되돌릴 수 없어요.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>취소</AlertDialogCancel>
            <AlertDialogAction variant="destructive" onClick={() => confirmDelete && remove(confirmDelete)}>
              삭제
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
