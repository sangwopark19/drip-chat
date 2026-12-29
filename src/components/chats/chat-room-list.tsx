"use client";

import { useId, useMemo, useState, useTransition, type ReactNode } from "react";
import { ProgressLink as Link } from "@/components/layout/intent-link";
import { BookUser, Check, Loader2, LockKeyhole, NotebookPen, Search, X } from "lucide-react";
import { toast } from "sonner";
import { roomReadings } from "@/components/chat/room-reading";
import { deleteRooms } from "@/app/(main)/chats/actions";
import { PairingBadge } from "@/components/character/character-card";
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
import { splitRooms } from "@/lib/chat-list";
import { resumeLabel } from "@/lib/resume-hint";
import { relativeTime } from "@/lib/format";
import { pairingBadges } from "@/lib/pairing";
import { cn } from "@/lib/utils";
import { RoomMenu } from "./room-menu";

/*
 * 채팅 목록 본체. 위 '이어서 대화하기'는 지금 열 수 있는 최근 방(최대 3개, lib/chat-list.ts splitRooms)을
 * 먼저 보여 주고, 지난 대화와 동일한 행을 사용한다.
 * 검색 중이거나 편집(여러 개 삭제) 중에는 묶음 없이 한 목록으로 보여 준다.
 *
 * /chats는 방문 분석이 클릭 이름으로 고정된 aria-label만 남긴다(lib/analytics/shared.ts clickLabel).
 * 캐릭터 이름·방 이름·대화 글이 수집되지 않도록 클릭되는 요소의 aria-label에는 고정 문구만 넣는다.
 * 링크는 화면 글자가 그대로 이름이 되고, 편집 중 선택 버튼은 aria-labelledby로 캐릭터 이름을 가리킨다(수집기는 aria-label만 읽는다).
 */

export type ChatRoomItem = {
  id: string;
  title: string;
  resumeHint?: string | null;
  scenario: string;
  characterName: string;
  characterImage: string | null;
  /** 관계 장르 (lib/pairing.ts) — 위 카드에만 배지로 보인다 */
  pairing: string;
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
  personaName: string | null;
  noteLabel: string | null;
};

const STATUS_LABEL: Record<Exclude<ChatRoomItem["status"], "ok">, { label: string; className: string }> = {
  deleted: { label: "삭제된 캐릭터", className: "bg-muted text-muted-foreground" },
  violated: { label: "정책 위반", className: "bg-destructive/15 text-destructive" },
  private: { label: "대화 불가", className: "bg-muted text-muted-foreground" },
  adult: { label: "성인 콘텐츠", className: "bg-rose-500/15 text-rose-600 dark:text-rose-300" },
};

/** tip은 검색·편집 중이 아닐 때 목록 위에 보이는 안내 */
export function ChatRoomList({ rooms, tip }: { rooms: ChatRoomItem[]; tip?: ReactNode }) {
  const [query, setQuery] = useState("");
  const [editing, setEditing] = useState(false);
  const [selected, setSelected] = useState<string[]>([]);
  const [confirm, setConfirm] = useState(false);
  const [pending, startTransition] = useTransition();

  const q = query.trim().toLowerCase();
  const filtered = useMemo(
    () => (q ? rooms.filter((r) => [r.characterName, r.title, r.scenario].some((name) => name.toLowerCase().includes(q))) : rooms),
    [rooms, q],
  );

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

  // 검색·편집 중에는 묶지 않고 한 목록으로
  const { resume, rest } = q || editing ? { resume: [], rest: filtered } : splitRooms(filtered);

  return (
    <>
      <div className="flex items-center justify-between gap-2 px-1">
        <h1 className="font-serif text-2xl font-bold lg:text-[30px]">채팅</h1>
        {editing ? (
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
        )}
      </div>

      <div className="relative">
        <Search className="absolute top-1/2 left-3.5 size-4 -translate-y-1/2 text-muted-foreground" />
        <Input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="이름, 시작 설정, 대화방으로 검색"
          className="h-12 rounded-xl bg-card px-10 text-base"
          aria-label="채팅 검색"
        />
        {query && (
          <button
            type="button"
            onClick={() => setQuery("")}
            className="absolute top-1/2 right-1 flex size-10 -translate-y-1/2 items-center justify-center rounded-full text-muted-foreground hover:text-foreground"
            aria-label="검색어 지우기"
          >
            <X className="size-4" />
          </button>
        )}
      </div>

      {!q && !editing && tip}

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
        <div className="flex flex-col gap-7 lg:gap-9">
          {resume.length > 0 && (
            <Section title="이어서 대화하기">
              <ul className="divide-y divide-border/70">
                {resume.map((r) => (
                  <RoomRow key={r.id} r={r} recent />
                ))}
              </ul>
            </Section>
          )}
          {rest.length > 0 && (
            <Section title={resume.length > 0 ? "지난 대화" : undefined}>
              <ul className="divide-y divide-border/70">
                {rest.map((r) => (
                  <RoomRow
                    key={r.id}
                    r={r}
                    editing={editing}
                    selected={selected.includes(r.id)}
                    onToggle={() => toggle(r.id)}
                  />
                ))}
              </ul>
            </Section>
          )}
        </div>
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

function Section({ title, children }: { title?: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-3">
      {title && <h2 className="px-1 text-[15px] font-semibold text-muted-foreground">{title}</h2>}
      {children}
    </section>
  );
}

function RoomRow({ r, recent, editing, selected, onToggle }: {
  r: ChatRoomItem;
  recent?: boolean;
  editing?: boolean;
  selected?: boolean;
  onToggle?: () => void;
}) {
  const nameId = useId();
  const status = r.status === "ok" ? null : STATUS_LABEL[r.status];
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
      <Cover r={r} className="size-[50px] rounded-full sm:size-14" />
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <div className="flex min-w-0 items-center gap-1.5">
          <span id={nameId} className={cn("line-clamp-2 text-base font-semibold leading-snug [overflow-wrap:anywhere]", status && "text-muted-foreground")}>
            {r.characterName}
          </span>
          {recent && pairingBadges(r.pairing).map((label) => <PairingBadge key={label} label={label} />)}
          <time dateTime={new Date(r.lastMessageAt).toISOString()} className="ml-auto shrink-0 text-xs text-muted-foreground">
            {relativeTime(r.lastMessageAt)}
          </time>
        </div>
        <div id={`${nameId}-room`} className="flex min-w-0 flex-wrap items-center gap-1.5 text-sm leading-snug">
          {status && <span className={cn("rounded px-1.5 py-px text-xs font-semibold", status.className)}>{status.label}</span>}
          {!status && resumeLabel(r.resumeHint) && <span className="font-medium text-primary">★ {resumeLabel(r.resumeHint)}</span>}
          {(r.title || r.scenario) && (
            <span className="line-clamp-2 [overflow-wrap:anywhere]">
              {Array.from(new Set([r.title, r.scenario].filter(Boolean))).join(" · ")}
            </span>
          )}
        </div>
        <Line r={r} className="truncate text-[13px] text-muted-foreground" />
        <Chips r={r} />
      </div>
    </>
  );
  return (
    <li className="relative flex items-center">
      {editing ? (
        <button
          type="button"
          role="checkbox"
          aria-checked={selected}
          aria-labelledby={`${nameId} ${nameId}-room`}
          onClick={onToggle}
          className="my-1 flex min-w-0 flex-1 items-center gap-3 rounded-lg px-1 py-3 text-left transition-colors hover:bg-muted/50"
        >
          {content}
        </button>
      ) : (
        <>
          <Link
            href={`/chat/${r.id}`}
            prefetch={false}
            className="my-1 flex min-w-0 flex-1 items-center gap-3 rounded-lg py-3 pr-11 pl-1 transition-colors hover:bg-muted/50"
          >
            {content}
          </Link>
          <RoomMenu roomId={r.id} hint={status ? undefined : r.resumeHint ?? null} characterName={r.characterName} className="absolute top-1/2 right-0 size-10 -translate-y-1/2" />
        </>
      )}
    </li>
  );
}

// ── 조각 ────────────────────────────────────────────────────────────────

/** 표지(위쪽 얼굴을 맞춘다). 가린 성인 대화는 '19' 칸, 표지가 없으면 이름 첫 글자. 열 수 없는 방은 흐리게 */
function Cover({ r, className }: { r: ChatRoomItem; className?: string }) {
  const [failed, setFailed] = useState<string | null>(null);
  if (r.characterImage && r.characterImage !== failed) {
    return (
      // eslint-disable-next-line @next/next/no-img-element
      <img
        src={r.characterImage}
        onError={() => setFailed(r.characterImage)}
        alt=""
        loading="lazy"
        className={cn("shrink-0 bg-muted object-cover object-top", r.status !== "ok" && "opacity-50 grayscale", className)}
      />
    );
  }
  return (
    <span aria-hidden className={cn("flex shrink-0 items-center justify-center bg-muted font-serif text-lg font-bold text-muted-foreground", className)}>
      {r.adultHidden ? "19" : r.status === "ok" ? r.characterName.slice(0, 1) : <LockKeyhole className="size-5" />}
    </span>
  );
}

/** 마지막 한 줄. 대사는 명조 따옴표로, 내 메시지는 '나' 표시를 붙인다 */
function Line({ r, className }: { r: ChatRoomItem; className?: string }) {
  if (r.adultHidden) return <p className={cn("text-muted-foreground", className)}>성인 콘텐츠 보기가 꺼져 있어 미리보기를 숨겼어요</p>;
  if (!r.line) {
    return <p className={cn("text-muted-foreground", className)}>{r.status === "ok" ? "대화를 시작해 보세요" : "미리보기가 제한된 대화예요"}</p>;
  }
  return (
    <p className={cn(r.status === "ok" ? "text-foreground/80" : "text-muted-foreground", className)}>
      {r.mine && (
        <span className="mr-1.5 inline-flex h-4 items-center rounded bg-muted px-1 align-[1px] text-[10px] font-semibold text-muted-foreground">나</span>
      )}
      <span className={cn(r.quoted && "font-serif tracking-tight")}>{r.quoted ? `“${r.line}”` : r.line}</span>
    </p>
  );
}

/** 기본이 아닌 페르소나·유저노트(방 메모)를 쓸 때만 작은 칩으로 */
function Chips({ r }: { r: ChatRoomItem }) {
  if (!r.personaName && !r.noteLabel) return null;
  const chip = "flex min-w-0 items-center gap-1 rounded-md bg-muted/70 px-1.5 py-0.5 text-[11px] leading-4 text-muted-foreground";
  return (
    <p className="flex min-w-0 gap-1.5 pt-0.5">
      {r.personaName && (
        <span className={cn(chip, "max-w-[50%]")}>
          <BookUser aria-hidden className="size-3 shrink-0" />
          <span className="truncate">{r.personaName}</span>
        </span>
      )}
      {r.noteLabel && (
        <span className={cn(chip, "max-w-[60%]")}>
          <NotebookPen aria-hidden className="size-3 shrink-0" />
          <span className="truncate">{r.noteLabel}</span>
        </span>
      )}
    </p>
  );
}
