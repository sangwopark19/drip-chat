"use client";

import { useId, useMemo, useState, useTransition } from "react";
import { ProgressLink as Link } from "@/components/layout/intent-link";
import { Check, Loader2, LockKeyhole, Search, X } from "lucide-react";
import { toast } from "sonner";
import { roomReadings } from "@/components/chat/room-reading";
import { deleteRooms } from "@/app/(main)/chats/actions";
import { PosterImage } from "@/components/character/poster-image";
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
import { InstallTip } from "@/components/web-app/install";
import { FEW_ROOMS, pinnedFirst, roomSuffix } from "@/lib/chat-list";
import { resumeLabel } from "@/lib/resume-hint";
import { relativeTime } from "@/lib/format";
import { cn } from "@/lib/utils";
import { RoomMenu } from "./room-menu";

/*
 * 채팅 목록 본체. 방마다 작품 표지, 이름, 마지막 한 줄, 시간만 보인다. '다음에 계속'으로 고정한 방이 맨 앞이고 나머지는 최근 순이다.
 *
 * /chats는 방문 분석이 클릭 이름으로 고정된 aria-label만 남긴다(lib/analytics/shared.ts clickLabel).
 * 캐릭터 이름·방 이름·대화 글이 수집되지 않도록 클릭되는 요소의 aria-label에는 고정 문구만 넣는다.
 * 링크는 화면 글자가 그대로 이름이 되고, 편집 중 선택 버튼은 aria-labelledby로 캐릭터 이름을 가리킨다(수집기는 aria-label만 읽는다).
 */

export type ChatRoomItem = {
  id: string;
  title: string;
  resumeHint?: string | null;
  /** 시작 설정 이름. 화면에는 보이지 않고 검색에만 쓴다 */
  scenario: string;
  characterName: string;
  /** 작품 표지 */
  characterImage: string | null;
  lastMessageAt: Date;
  /** 마지막 메시지 한 줄 (lib/chat-list.ts roomLine). 성인 대화 미리보기를 가리면 빈 글 */
  line: string;
  /** line이 따옴표로 묶인 대사인지 */
  quoted: boolean;
  /** 마지막 메시지가 내 메시지인지 ('나' 표시) */
  mine: boolean;
  adultHidden: boolean;
  /** ok | deleted(삭제된 캐릭터) | violated(정책 위반) | private(비공개·심사 중) | adult(성인 콘텐츠 보기 꺼짐) */
  status: "ok" | "deleted" | "violated" | "private" | "adult";
};

const STATUS_LABEL: Record<Exclude<ChatRoomItem["status"], "ok">, string> = {
  deleted: "삭제된 캐릭터",
  violated: "정책 위반",
  private: "대화 불가",
  adult: "성인 콘텐츠",
};

/** installTip: 검색·편집 중이 아닐 때 목록 아래에 홈 화면 추가 안내를 보인다 */
export function ChatRoomList({ rooms, installTip }: { rooms: ChatRoomItem[]; installTip: boolean }) {
  const [query, setQuery] = useState("");
  const [editing, setEditing] = useState(false);
  const [selected, setSelected] = useState<string[]>([]);
  const [confirm, setConfirm] = useState(false);
  const [pending, startTransition] = useTransition();

  const q = query.trim().toLowerCase();
  const filtered = useMemo(() => {
    const found = q ? rooms.filter((r) => [r.characterName, r.title, r.scenario].some((name) => name.toLowerCase().includes(q))) : rooms;
    return pinnedFirst(found);
  }, [rooms, q]);

  const toggle = (id: string) => setSelected((s) => (s.includes(id) ? s.filter((x) => x !== id) : [...s, id]));
  const allSelected = filtered.length > 0 && filtered.every((r) => selected.includes(r.id));

  const removeSelected = () =>
    startTransition(async () => {
      const res = await deleteRooms(selected);
      if (!res.ok) return void toast.error(res.error);
      selected.forEach((id) => roomReadings.forget(id));
      toast.success(`대화방 ${res.data.deleted}개를 삭제했어요`);
      setSelected([]);
      setEditing(false);
      setConfirm(false);
    });

  return (
    <div className="flex min-w-0 flex-col gap-2">
      <div className="flex min-h-11 items-center justify-between gap-2">
        <h1 className="text-page font-bold">채팅</h1>
        <Button
          variant="ghost"
          size="lg"
          className="-mr-3 px-3"
          onClick={() => {
            setEditing(!editing);
            setSelected([]);
          }}
        >
          {editing ? "완료" : "편집"}
        </Button>
      </div>

      {(rooms.length > FEW_ROOMS || query) && (
        <div className="relative">
          <Search aria-hidden className="absolute top-1/2 left-3.5 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="이름으로 찾기"
            className="h-11 rounded-full bg-card px-10 text-base"
            aria-label="채팅 검색"
          />
          {query && (
            <button
              type="button"
              onClick={() => setQuery("")}
              className="absolute top-0 right-0 flex size-11 items-center justify-center rounded-full text-muted-foreground hover:text-foreground"
              aria-label="검색어 지우기"
            >
              <X className="size-4" />
            </button>
          )}
        </div>
      )}

      {editing && (
        <div className="flex items-center justify-between gap-2 rounded-card bg-muted py-1 pr-1 pl-3">
          <label className="flex min-h-11 items-center gap-2 text-sm">
            <Checkbox checked={allSelected} onCheckedChange={(v) => setSelected(v === true ? filtered.map((r) => r.id) : [])} />
            전체 선택
          </label>
          <Button size="lg" variant="destructive" disabled={!selected.length || pending} onClick={() => setConfirm(true)}>
            {pending && <Loader2 className="animate-spin" />}
            {selected.length ? `${selected.length}개 삭제` : "삭제"}
          </Button>
        </div>
      )}

      {filtered.length === 0 ? (
        <p className="py-12 text-center text-sm [overflow-wrap:anywhere] text-muted-foreground">&lsquo;{query}&rsquo;에 맞는 대화가 없어요</p>
      ) : (
        <ul className="flex flex-col">
          {filtered.map((r) => (
            <RoomRow key={r.id} r={r} editing={editing} selected={selected.includes(r.id)} onToggle={() => toggle(r.id)} />
          ))}
        </ul>
      )}

      {installTip && !q && !editing && <InstallTip />}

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
    </div>
  );
}

function RoomRow({ r, editing, selected, onToggle }: { r: ChatRoomItem; editing: boolean; selected: boolean; onToggle: () => void }) {
  const nameId = useId();
  const locked = r.status !== "ok";
  const pinned = locked ? null : resumeLabel(r.resumeHint);
  const suffix = roomSuffix(r.characterName, r.title);
  const content = (
    <>
      {editing && (
        // 행 전체가 선택 버튼이라 체크 표시는 모양만 그린다.
        <span
          aria-hidden
          className={cn(
            "flex size-5 shrink-0 items-center justify-center rounded-md border border-input",
            selected && "border-primary bg-primary text-primary-foreground",
          )}
        >
          {selected && <Check className="size-3.5" />}
        </span>
      )}
      <Cover r={r} />
      <span className="flex min-w-0 flex-1 flex-col gap-1">
        <span className="flex min-w-0 items-baseline gap-2">
          <span id={nameId} className={cn("min-w-0 truncate text-body font-bold", locked && "text-muted-foreground")}>
            {r.characterName}
            {suffix && <span className="font-medium text-muted-foreground"> {suffix}</span>}
          </span>
          <time dateTime={new Date(r.lastMessageAt).toISOString()} className="ml-auto shrink-0 text-label text-subtle">
            {relativeTime(r.lastMessageAt)}
          </time>
        </span>
        {pinned && <span className="truncate text-label font-semibold">★ {pinned}</span>}
        <Line r={r} />
      </span>
    </>
  );
  const row = "flex min-w-0 flex-1 items-center gap-3 rounded-poster py-2.5 text-left transition-colors hover:bg-muted/50";
  return (
    <li className="relative flex items-center">
      {editing ? (
        <button type="button" role="checkbox" aria-checked={selected} aria-labelledby={nameId} onClick={onToggle} className={row}>
          {content}
        </button>
      ) : (
        <>
          <Link href={`/chat/${r.id}`} prefetch={false} className={cn(row, "pr-11")}>
            {content}
          </Link>
          <RoomMenu roomId={r.id} hint={locked ? undefined : r.resumeHint ?? null} characterName={r.characterName} className="absolute top-1/2 -right-2 -translate-y-1/2" />
        </>
      )}
    </li>
  );
}

/** 3:4 표지. 가린 성인 대화는 '19' 칸, 열 수 없는 방은 자물쇠 */
function Cover({ r }: { r: ChatRoomItem }) {
  const locked = r.status !== "ok";
  return (
    <span aria-hidden className={cn("relative flex aspect-[3/4] w-14 shrink-0 items-center justify-center overflow-hidden rounded-lg bg-muted text-lg font-bold text-muted-foreground", locked && "opacity-60")}>
      {r.adultHidden ? "19" : locked ? <LockKeyhole className="size-5" /> : <PosterImage src={r.characterImage} />}
    </span>
  );
}

/** 마지막 한 줄. 대사는 따옴표로, 내 메시지는 '나'를 앞에 붙인다. 열 수 없는 방은 까닭을 적는다 */
function Line({ r }: { r: ChatRoomItem }) {
  if (r.status !== "ok") return <span className="truncate text-sub text-muted-foreground">{STATUS_LABEL[r.status]}</span>;
  if (!r.line) return <span className="truncate text-sub text-muted-foreground">대화를 시작해 보세요</span>;
  return (
    <span className="truncate font-serif text-body text-muted-foreground">
      {r.mine && "나: "}{r.quoted ? `“${r.line}”` : r.line}
    </span>
  );
}
