"use client";

import { useId, useMemo, useState, useTransition, type ReactNode } from "react";
import Link from "next/link";
import { BookUser, Check, Loader2, NotebookPen, Search, X } from "lucide-react";
import { toast } from "sonner";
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
import { relativeTime } from "@/lib/format";
import { pairingBadges } from "@/lib/pairing";
import { cn } from "@/lib/utils";
import { RoomMenu } from "./room-menu";

/*
 * 채팅 목록 본체. 위 '이어서 대화하기'는 지금 열 수 있는 최근 방(최대 3개, lib/chat-list.ts splitRooms)을
 * 홈 이어하기와 같은 대사 카드로, 아래 '지난 대화'는 나머지 방을 촘촘한 목록으로 보여 준다.
 * 검색 중이거나 편집(여러 개 삭제) 중에는 묶음 없이 한 목록으로 보여 준다.
 *
 * /chats는 방문 분석이 클릭 이름으로 고정된 aria-label만 남긴다(lib/analytics/shared.ts clickLabel).
 * 캐릭터 이름·방 이름·대화 글이 수집되지 않도록 클릭되는 요소의 aria-label에는 고정 문구만 넣는다.
 * 링크는 화면 글자가 그대로 이름이 되고, 편집 중 선택 버튼은 aria-labelledby로 캐릭터 이름을 가리킨다(수집기는 aria-label만 읽는다).
 */

export type ChatRoomItem = {
  id: string;
  title: string;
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

/** 흰 카드 바탕 (홈 home-sections.tsx와 같은 값) */
const CARD = "border border-border/60 bg-card shadow-[0_2px_12px_rgb(0_0_0/0.04)]";

export function ChatRoomList({ rooms }: { rooms: ChatRoomItem[] }) {
  const [query, setQuery] = useState("");
  const [editing, setEditing] = useState(false);
  const [selected, setSelected] = useState<string[]>([]);
  const [confirm, setConfirm] = useState(false);
  const [pending, startTransition] = useTransition();

  const q = query.trim().toLowerCase();
  const filtered = useMemo(
    () => (q ? rooms.filter((r) => r.characterName.toLowerCase().includes(q) || r.title.toLowerCase().includes(q)) : rooms),
    [rooms, q],
  );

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

  // 검색·편집 중에는 묶지 않고 한 목록으로
  const { resume, rest } = q || editing ? { resume: [], rest: filtered } : splitRooms(filtered);

  return (
    <>
      <div className="flex items-center justify-between gap-2 px-1">
        <h1 className="text-xl font-bold lg:text-2xl">채팅 목록</h1>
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
          placeholder="캐릭터 이름이나 대화방 이름으로 찾기"
          className="h-11 rounded-xl bg-card pl-10"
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
        <div className="flex flex-col gap-7 lg:gap-9">
          {resume.length > 0 && (
            <Section title="이어서 대화하기">
              <ul className="grid gap-3 lg:grid-cols-3 lg:gap-4">
                {resume.map((r) => (
                  <ResumeCard key={r.id} r={r} />
                ))}
              </ul>
            </Section>
          )}
          {rest.length > 0 && (
            <Section title={resume.length > 0 ? "지난 대화" : undefined}>
              <ul className={cn("flex flex-col divide-y divide-border/50 rounded-2xl px-1.5", CARD)}>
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
      {title && <h2 className="px-1 text-base font-bold tracking-tight lg:text-lg">{title}</h2>}
      {children}
    </section>
  );
}

// ── 이어서 대화하기: 대사 카드 ──────────────────────────────────────────

/** 홈 '최근 대화한 캐릭터'처럼 마지막 대사와 시각으로 어디까지 했는지 떠올리게 한다. 좁은 화면은 가로, 넓은 화면은 세 장이 나란히 선다 */
function ResumeCard({ r }: { r: ChatRoomItem }) {
  return (
    <li className="relative">
      <Link
        href={`/chat/${r.id}`}
        prefetch={false}
        className={cn(
          "flex h-full gap-3.5 rounded-2xl p-3 pr-11 transition hover:shadow-md lg:flex-col lg:gap-0 lg:overflow-hidden lg:rounded-[20px] lg:p-0",
          CARD,
        )}
      >
        <Cover r={r} className="h-24 w-[72px] rounded-xl lg:h-36 lg:w-full lg:rounded-none" />
        <div className="flex min-w-0 flex-1 flex-col gap-1 lg:p-4">
          <p className="flex min-w-0 items-center gap-1.5">
            <span className="truncate font-serif text-base font-semibold lg:text-lg">
              {r.characterName}
            </span>
            {pairingBadges(r.pairing).map((b) => (
              <PairingBadge key={b} label={b} />
            ))}
          </p>
          {r.title && <p className="truncate text-xs text-muted-foreground">{r.title}</p>}
          <Line r={r} className="line-clamp-2 text-sm lg:text-[15px]" />
          <Chips r={r} />
          <time dateTime={new Date(r.lastMessageAt).toISOString()} className="mt-auto pt-0.5 text-[11px] text-muted-foreground/80">
            {relativeTime(r.lastMessageAt)}
          </time>
        </div>
      </Link>
      <RoomMenu
        roomId={r.id}
        characterName={r.characterName}
        className="absolute top-2 right-2 lg:bg-background/80 lg:backdrop-blur-sm lg:hover:bg-background"
      />
    </li>
  );
}

// ── 지난 대화: 촘촘한 목록 ──────────────────────────────────────────────

function RoomRow({ r, editing, selected, onToggle }: { r: ChatRoomItem; editing: boolean; selected: boolean; onToggle: () => void }) {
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
      <Cover r={r} className="h-16 w-12 rounded-lg" />
      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
        <div className="flex min-w-0 items-center gap-1.5">
          <span id={nameId} className={cn("truncate font-serif text-[15px] font-semibold", r.status !== "ok" && "text-muted-foreground")}>
            {r.characterName}
          </span>
          {r.title && <span className="min-w-0 truncate text-xs text-muted-foreground">{r.title}</span>}
          {status && <span className={cn("shrink-0 rounded px-1.5 py-px text-[10px] font-semibold", status.className)}>{status.label}</span>}
          <time dateTime={new Date(r.lastMessageAt).toISOString()} className="ml-auto shrink-0 pl-1 text-[11px] text-muted-foreground/80">
            {relativeTime(r.lastMessageAt)}
          </time>
        </div>
        <Line r={r} className="truncate text-[13px]" />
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
          aria-labelledby={nameId}
          onClick={onToggle}
          className="my-1 flex min-w-0 flex-1 items-center gap-3 rounded-xl px-2 py-2 text-left transition-colors hover:bg-muted/50"
        >
          {content}
        </button>
      ) : (
        <>
          <Link
            href={`/chat/${r.id}`}
            prefetch={false}
            className="my-1 flex min-w-0 flex-1 items-center gap-3 rounded-xl py-2 pr-10 pl-2 transition-colors hover:bg-muted/50"
          >
            {content}
          </Link>
          <RoomMenu roomId={r.id} characterName={r.characterName} className="absolute top-1/2 right-1 -translate-y-1/2" />
        </>
      )}
    </li>
  );
}

// ── 조각 ────────────────────────────────────────────────────────────────

/** 표지(위쪽 얼굴을 맞춘다). 가린 성인 대화는 '19' 칸, 표지가 없으면 이름 첫 글자. 열 수 없는 방은 흐리게 */
function Cover({ r, className }: { r: ChatRoomItem; className?: string }) {
  if (r.characterImage) {
    return (
      // eslint-disable-next-line @next/next/no-img-element
      <img
        src={r.characterImage}
        alt=""
        loading="lazy"
        className={cn("shrink-0 bg-muted object-cover object-top", r.status !== "ok" && "opacity-50 grayscale", className)}
      />
    );
  }
  return (
    <span aria-hidden className={cn("flex shrink-0 items-center justify-center bg-muted font-serif text-lg font-bold text-muted-foreground", className)}>
      {r.adultHidden ? "19" : r.characterName.slice(0, 1)}
    </span>
  );
}

/** 마지막 한 줄. 대사는 명조 따옴표로, 내 메시지는 '나' 표시를 붙인다 */
function Line({ r, className }: { r: ChatRoomItem; className?: string }) {
  if (r.adultHidden) return <p className={cn("text-muted-foreground", className)}>성인 콘텐츠 보기가 꺼져 있어 미리보기를 숨겼어요</p>;
  if (!r.line) {
    return <p className={cn("text-muted-foreground", className)}>{r.status === "ok" ? "대화를 시작해 보세요" : "지금은 열 수 없는 대화예요"}</p>;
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
