"use client";

import { useId, useSyncExternalStore, useTransition, type ReactNode } from "react";
import Link from "next/link";
import {
  Bookmark,
  BookOpen,
  BookUser,
  BrainCircuit,
  Download,
  Eraser,
  Images,
  Info,
  MessageSquarePlus,
  MessagesSquare,
  NotebookPen,
  PencilLine,
  Settings2,
  SunMoon,
  Trash2,
  type LucideIcon,
} from "lucide-react";
import { useTheme } from "next-themes";
import { startChat } from "@/app/(main)/chat/actions";
import { resumeLabel } from "@/lib/resume-hint";
import { cn } from "@/lib/utils";
import type { MenuPanel } from "./chat-menu";
import type { ChatCharacter, RoomState } from "./types";

/*
 * 대화방 정보: 대화방 메뉴를 묶음으로 나눠 보여 준다.
 * - 넓은 화면(xl, 1280px 이상)은 대화 오른쪽 패널에, 그보다 좁은 화면은 머리의 메뉴 버튼이 여는 서랍에 같은 목록을 그린다.
 * - 자주 여는 메모리북·유저노트·앨범·설정은 위쪽 아이콘으로, 나머지는 기억 · 이 대화방 · 관리 묶음의 줄로 둔다.
 * - 눌렀을 때 여는 패널·대화창은 chat-menu.tsx가 그린다(onOpen). 서랍은 눌렀을 때 닫는다(onDone).
 * - 강조색은 쓰지 않는다(마이페이지 me-sections.tsx와 같은 결). 삭제만 빨간 글자.
 */

// ── 옆 패널 열림 상태 (이 기기에 기억) ─────────────────────────────────

const PANEL_KEY = "areun.roomInfoPanel";
const panelListeners = new Set<() => void>();
/** 저장소를 쓸 수 없는 환경에서 이번 화면 동안만 쓰는 값 */
let panelFallback = false;

function readPanel() {
  try {
    const saved = window.localStorage.getItem(PANEL_KEY);
    return saved === null ? panelFallback : saved !== "closed";
  } catch {
    return panelFallback;
  }
}

function writePanel(open: boolean) {
  panelFallback = open;
  try {
    window.localStorage.setItem(PANEL_KEY, open ? "open" : "closed");
  } catch {
    // 저장소를 쓸 수 없으면 panelFallback으로 이번 화면에서만 바뀐다.
  }
  for (const listener of panelListeners) listener();
}

function subscribePanel(onChange: () => void) {
  panelListeners.add(onChange);
  window.addEventListener("storage", onChange);
  return () => {
    panelListeners.delete(onChange);
    window.removeEventListener("storage", onChange);
  };
}

/** 넓은 화면의 대화방 정보 패널을 열어 둘지. 고른 적이 없으면 본문부터 보여 준다. */
export function useRoomInfoPanel() {
  const open = useSyncExternalStore(subscribePanel, readPanel, () => false);
  return [open, () => writePanel(!open)] as const;
}

// ── 목록 ────────────────────────────────────────────────────────────────

export function RoomInfo({
  room,
  character,
  roomCount,
  readOnly,
  onOpen,
  onSaveText,
  onDone,
  className,
}: {
  room: RoomState;
  character: Pick<ChatCharacter, "id">;
  roomCount: number;
  readOnly: boolean;
  /** 패널·대화창 열기 (chat-menu.tsx) */
  onOpen: (panel: MenuPanel) => void;
  onSaveText: () => void;
  /** 항목을 누른 뒤 부른다 (서랍 닫기) */
  onDone?: () => void;
  className?: string;
}) {
  const [pending, startTransition] = useTransition();
  const run = (action: () => void) => () => {
    onDone?.();
    action();
  };
  const open = (panel: MenuPanel) => run(() => onOpen(panel));
  const newRoom = run(() => {
    const fd = new FormData();
    fd.set("characterId", character.id);
    fd.set("scenarioIndex", String(room.scenarioIndex));
    fd.set("newRoom", "1");
    startTransition(() => startChat(fd));
  });

  const tiles: { panel: MenuPanel; label: string; icon: LucideIcon; disabled?: boolean }[] = [
    { panel: "memoryBook", label: "메모리북", icon: BookOpen },
    { panel: "note", label: "유저노트", icon: NotebookPen, disabled: readOnly },
    { panel: "album", label: "앨범", icon: Images },
    { panel: "settings", label: "설정", icon: Settings2, disabled: readOnly },
  ];

  return (
    <div className={cn("flex flex-col gap-5", className)}>
      <div className="grid grid-cols-4 gap-2">
        {tiles.map(({ panel, label, icon: Icon, disabled }) => (
          <button
            key={panel}
            type="button"
            onClick={open(panel)}
            disabled={disabled}
            className="flex min-w-0 flex-col items-center justify-center gap-1.5 rounded-2xl bg-muted/50 px-1 py-3.5 text-center outline-none transition hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-50"
          >
            <Icon aria-hidden className="size-5 text-muted-foreground" />
            <span className="truncate text-xs font-medium">{label}</span>
          </button>
        ))}
      </div>

      <Group title="기억">
        <Row icon={BookUser} label="페르소나" onClick={open("persona")} disabled={readOnly} />
        <Row
          icon={BrainCircuit}
          label="세부기억"
          onClick={open("memory")}
          value={room.detailedMemory ? <span className="text-primary">켜짐</span> : undefined}
        />
      </Group>

      <Group title="이 대화방">
        {!readOnly && <Row icon={Bookmark} label="다음에 계속" onClick={open("resume")} value={resumeLabel(room.resumeHint)} />}
        <Row icon={MessageSquarePlus} label="새 대화 시작" onClick={newRoom} disabled={pending || readOnly} />
        <Row icon={MessagesSquare} label={`대화방 목록 (${roomCount})`} onClick={open("rooms")} />
        <Row icon={PencilLine} label="대화방 이름 변경" onClick={open("rename")} />
        <Row icon={Download} label="대화 저장 (텍스트)" onClick={run(onSaveText)} />
        <Row icon={Info} label="캐릭터 정보" href={`/character/${character.id}`} onClick={onDone} />
      </Group>

      {/* 좁은 화면의 대화방은 앱 상단 바(테마 버튼)를 숨기므로 여기서도 바꿀 수 있게 둔다 */}
      <Group title="화면">
        <ThemeRow />
      </Group>

      <Group title="관리">
        <Row icon={Eraser} label="대화 초기화" onClick={open("reset")} disabled={readOnly} />
        <Row icon={Trash2} label="대화방 삭제" onClick={open("delete")} destructive />
      </Group>
    </div>
  );
}

function Group({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="flex min-w-0 flex-col" aria-label={title}>
      <h3 className="px-1 pb-1 text-xs font-semibold text-muted-foreground">{title}</h3>
      <ul className="flex flex-col">{children}</ul>
    </section>
  );
}

function Row({
  icon: Icon,
  label,
  value,
  href,
  onClick,
  disabled,
  destructive,
}: {
  icon: LucideIcon;
  label: string;
  value?: ReactNode;
  href?: string;
  onClick?: () => void;
  disabled?: boolean;
  destructive?: boolean;
}) {
  const className = cn(
    "flex h-11 w-full items-center gap-3 rounded-lg px-1 text-left outline-none transition-colors hover:bg-foreground/[0.04] focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-50",
    destructive && "text-destructive",
  );
  const body = (
    <>
      <Icon aria-hidden className={cn("size-[18px] shrink-0", destructive ? "text-destructive" : "text-muted-foreground")} />
      <span className="min-w-0 flex-1 truncate text-sm">{label}</span>
      {value && <span className="shrink-0 text-xs font-medium">{value}</span>}
    </>
  );
  return (
    <li className="border-b border-border/50 last:border-b-0">
      {href ? (
        <Link href={href} onClick={onClick} className={className}>
          {body}
        </Link>
      ) : (
        <button type="button" onClick={onClick} disabled={disabled} className={className}>
          {body}
        </button>
      )}
    </li>
  );
}

const THEMES = [
  { value: "system", label: "기기" },
  { value: "light", label: "라이트" },
  { value: "dark", label: "다크" },
] as const;

const noSubscribe = () => () => {};

/** 화면 테마 (앱 상단 바의 테마 메뉴와 같은 값). 서버 그림에는 고른 값을 표시하지 않는다(저장된 테마는 브라우저만 안다) */
function ThemeRow() {
  const { theme, setTheme } = useTheme();
  const mounted = useSyncExternalStore(noSubscribe, () => true, () => false);
  const current = mounted ? (theme ?? "system") : null;
  const labelId = useId();
  return (
    <li className="flex h-11 items-center gap-3 px-1">
      <SunMoon aria-hidden className="size-[18px] shrink-0 text-muted-foreground" />
      <span id={labelId} className="min-w-0 flex-1 truncate text-sm">
        테마
      </span>
      <div role="group" aria-labelledby={labelId} className="flex shrink-0 gap-0.5 rounded-full bg-muted/60 p-0.5">
        {THEMES.map(({ value, label }) => (
          <button
            key={value}
            type="button"
            aria-pressed={current === value}
            onClick={() => setTheme(value)}
            className={cn(
              "h-8 rounded-full px-2.5 text-xs font-medium text-muted-foreground outline-none transition-colors hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring",
              current === value && "bg-background text-foreground shadow-sm",
            )}
          >
            {label}
          </button>
        ))}
      </div>
    </li>
  );
}
