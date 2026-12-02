"use client";

import { useMemo, useState, useTransition } from "react";
import Link from "next/link";
import { BookUser, Check, Loader2, MessageCircleDashed, NotebookPen, Search, X } from "lucide-react";
import { toast } from "sonner";
import { deleteRooms } from "@/app/(main)/chats/actions";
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
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { relativeTime } from "@/lib/format";
import { cn } from "@/lib/utils";
import { DeleteRoomButton } from "./delete-room-button";

export type ChatRoomItem = {
  id: string;
  title: string;
  characterName: string;
  characterImage: string | null;
  lastMessageAt: Date;
  messageCount: number;
  /** 마지막 메시지 한 줄 (성인 대화 미리보기를 가리면 빈 문자열) */
  preview: string;
  adultHidden: boolean;
  isAdult: boolean;
  /** ok | deleted(삭제된 캐릭터) | violated(정책 위반) | private(비공개·심사 중) | adult(성인 콘텐츠 보기 꺼짐) */
  status: "ok" | "deleted" | "violated" | "private" | "adult";
  personaName: string | null;
  noteLabel: string | null;
};

const STATUS_LABEL: Record<Exclude<ChatRoomItem["status"], "ok">, { label: string; className: string }> = {
  deleted: { label: "삭제된 캐릭터", className: "bg-muted text-muted-foreground" },
  violated: { label: "정책 위반", className: "bg-destructive/15 text-destructive" },
  private: { label: "대화 불가", className: "bg-muted text-muted-foreground" },
  adult: { label: "성인 콘텐츠", className: "bg-rose-500/15 text-rose-300" },
};

export function ChatRoomList({ rooms }: { rooms: ChatRoomItem[] }) {
  const [query, setQuery] = useState("");
  const [editing, setEditing] = useState(false);
  const [selected, setSelected] = useState<string[]>([]);
  const [confirm, setConfirm] = useState(false);
  const [pending, startTransition] = useTransition();

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return rooms;
    return rooms.filter((r) => r.characterName.toLowerCase().includes(q) || r.title.toLowerCase().includes(q));
  }, [rooms, query]);

  const toggle = (id: string) => setSelected((s) => (s.includes(id) ? s.filter((x) => x !== id) : [...s, id]));
  const allSelected = filtered.length > 0 && filtered.every((r) => selected.includes(r.id));

  const removeSelected = () =>
    startTransition(async () => {
      const res = await deleteRooms(selected);
      if (!res.ok) return void toast.error(res.error);
      toast.success(`대화방 ${res.data.deleted}개를 삭제했어요`);
      setSelected([]);
      setEditing(false);
      setConfirm(false);
    });

  const header = (
    <div className="flex items-center justify-between gap-2 px-1">
      <h1 className="text-xl font-bold">채팅 목록</h1>
      {rooms.length > 0 &&
        (editing ? (
          <Button
            variant="ghost"
            size="sm"
            onClick={() => {
              setEditing(false);
              setSelected([]);
            }}
          >
            완료
          </Button>
        ) : (
          <Button variant="ghost" size="sm" onClick={() => setEditing(true)}>
            편집
          </Button>
        ))}
    </div>
  );

  if (rooms.length === 0) {
    return (
      <>
        {header}
        <div className="flex flex-col items-center gap-3 rounded-2xl border border-dashed px-6 py-16 text-center">
          <span className="flex size-12 items-center justify-center rounded-full bg-primary/12 text-primary">
            <MessageCircleDashed className="size-6" />
          </span>
          <div className="flex flex-col gap-1">
            <p className="font-semibold">아직 시작한 대화가 없어요</p>
            <p className="text-sm text-muted-foreground">마음에 드는 캐릭터를 찾아 첫 마디를 건네 보세요.</p>
          </div>
          <Button asChild className="bg-brand mt-1 rounded-xl px-4 font-semibold text-white">
            <Link href="/">캐릭터 둘러보기</Link>
          </Button>
        </div>
      </>
    );
  }

  return (
    <>
      {header}
      <div className="relative">
        <Search className="absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
        <Input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="캐릭터 이름이나 대화방 이름으로 찾기"
          className="h-10 rounded-xl pl-9"
          aria-label="채팅 검색"
        />
        {query && (
          <button
            type="button"
            onClick={() => setQuery("")}
            className="absolute top-1/2 right-2 -translate-y-1/2 rounded p-1 text-muted-foreground hover:text-foreground"
            aria-label="검색어 지우기"
          >
            <X className="size-4" />
          </button>
        )}
      </div>

      {editing && (
        <div className="flex items-center justify-between gap-2 rounded-xl bg-muted/60 px-3 py-2">
          <label className="flex items-center gap-2 text-sm">
            <Checkbox checked={allSelected} onCheckedChange={(v) => setSelected(v === true ? filtered.map((r) => r.id) : [])} />
            전체 선택
          </label>
          <Button size="sm" variant="destructive" disabled={!selected.length || pending} onClick={() => setConfirm(true)}>
            {pending && <Loader2 className="animate-spin" />}
            {selected.length ? `${selected.length}개 삭제` : "삭제"}
          </Button>
        </div>
      )}

      {filtered.length === 0 ? (
        <p className="py-12 text-center text-sm text-muted-foreground">&lsquo;{query}&rsquo;에 맞는 대화가 없어요</p>
      ) : (
        <ul className="flex flex-col gap-1">
          {filtered.map((r) => {
            const status = r.status === "ok" ? null : STATUS_LABEL[r.status];
            const content = (
              <>
                {editing && (
                  // 행 전체가 선택 버튼이라 체크 표시는 모양만 그린다.
                  <span
                    aria-hidden
                    className={cn(
                      "flex size-5 shrink-0 items-center justify-center rounded-md border border-input",
                      selected.includes(r.id) && "border-primary bg-primary text-primary-foreground",
                    )}
                  >
                    {selected.includes(r.id) && <Check className="size-3.5" />}
                  </span>
                )}
                <span className="relative shrink-0">
                  {r.characterImage ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={r.characterImage}
                      alt=""
                      loading="lazy"
                      className={cn("size-14 rounded-full bg-muted object-cover ring-1 ring-border", r.status !== "ok" && "opacity-50 grayscale")}
                    />
                  ) : (
                    <span className="flex size-14 items-center justify-center rounded-full bg-muted text-lg font-bold text-muted-foreground ring-1 ring-border">
                      {r.adultHidden ? "19" : r.characterName.slice(0, 1)}
                    </span>
                  )}
                </span>
                <div className="flex min-w-0 flex-1 flex-col gap-1">
                  <div className="flex items-center gap-2">
                    <p className="min-w-0 truncate font-semibold">
                      {r.characterName}
                      {r.title && <span className="ml-1.5 text-sm font-normal text-muted-foreground">{r.title}</span>}
                    </p>
                    {status && <span className={cn("shrink-0 rounded px-1.5 py-px text-[10px] font-semibold", status.className)}>{status.label}</span>}
                    <span className="ml-auto shrink-0 text-xs text-muted-foreground">{relativeTime(r.lastMessageAt)}</span>
                  </div>
                  <p className="truncate text-sm text-muted-foreground">
                    {r.adultHidden
                      ? "성인 콘텐츠 보기가 꺼져 있어 미리보기를 숨겼어요"
                      : r.preview || (r.status === "ok" ? "대화를 시작해 보세요" : "지금은 열 수 없는 대화예요")}
                  </p>
                  <p className="flex min-w-0 items-center gap-3 text-[11px] text-muted-foreground/80">
                    <span className="flex min-w-0 items-center gap-1">
                      <BookUser className="size-3 shrink-0" />
                      <span className="truncate">{r.personaName ?? "기본 프로필"}</span>
                    </span>
                    <span className="flex min-w-0 items-center gap-1">
                      <NotebookPen className="size-3 shrink-0" />
                      <span className="truncate">{r.noteLabel ?? "유저노트 없음"}</span>
                    </span>
                  </p>
                </div>
              </>
            );
            return (
              <li key={r.id} className="group flex items-center gap-1 rounded-2xl pr-2 transition-colors hover:bg-muted/50">
                {editing ? (
                  <button
                    type="button"
                    role="checkbox"
                    aria-checked={selected.includes(r.id)}
                    aria-label={`${r.characterName} 대화방 선택`}
                    onClick={() => toggle(r.id)}
                    className="flex min-w-0 flex-1 items-center gap-3 p-3 text-left"
                  >
                    {content}
                  </button>
                ) : (
                  <>
                    <Link href={`/chat/${r.id}`} className="flex min-w-0 flex-1 items-center gap-3 p-3">
                      {content}
                    </Link>
                    <DeleteRoomButton roomId={r.id} characterName={r.characterName} />
                  </>
                )}
              </li>
            );
          })}
        </ul>
      )}

      <AlertDialog open={confirm} onOpenChange={setConfirm}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>대화방 {selected.length}개를 삭제할까요?</AlertDialogTitle>
            <AlertDialogDescription>선택한 대화방의 대화와 기억이 모두 사라지며 되돌릴 수 없어요.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>취소</AlertDialogCancel>
            <AlertDialogAction variant="destructive" disabled={pending} onClick={removeSelected}>
              삭제
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
