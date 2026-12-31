"use client";

import { useId, useSyncExternalStore, type ReactNode } from "react";
import Link from "next/link";
import {
  Bookmark,
  BookOpen,
  BookUser,
  BrainCircuit,
  ChevronDown,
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
import { resumeLabel } from "@/lib/resume-hint";
import { cn } from "@/lib/utils";
import type { MenuPanel } from "./chat-menu";
import type { ChatCharacter, RoomState } from "./types";

/*
 * 대화방 메뉴의 목록.
 * - 넓은 화면(xl, 1280px 이상)은 대화 오른쪽 패널에, 그보다 좁은 화면은 머리의 메뉴 버튼이 여는 서랍에 같은 목록을 그린다.
 * - 자주 여는 메모리북·유저노트·앨범·설정은 위쪽 아이콘으로, 새 대화·대화방 목록·기억은 그 아래 줄로 두고, 나머지는 '더 보기'에 접어 둔다.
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
  children,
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
  /** 목록 위에 둘 줄 (남은 크라운) */
  children?: ReactNode;
}) {
  const run = (action: () => void) => () => {
    onDone?.();
    action();
  };
  const open = (panel: MenuPanel) => run(() => onOpen(panel));
  const tiles: { panel: MenuPanel; label: string; icon: LucideIcon; disabled?: boolean }[] = [
    { panel: "memoryBook", label: "메모리북", icon: BookOpen },
    { panel: "note", label: "유저노트", icon: NotebookPen, disabled: readOnly },
    { panel: "album", label: "앨범", icon: Images },
    { panel: "settings", label: "설정", icon: Settings2, disabled: readOnly },
  ];

  return (
    <div className={cn("flex flex-col gap-4", className)}>
      {children}
      <div className="grid grid-cols-4 gap-2">
        {tiles.map(({ panel, label, icon: Icon, disabled }) => (
          <button
            key={panel}
            type="button"
            onClick={open(panel)}
            disabled={disabled}
            aria-label={label}
            className="flex min-w-0 flex-col items-center justify-center gap-1.5 rounded-card bg-muted/50 px-1 py-3.5 text-center outline-none transition hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-50"
          >
            <Icon aria-hidden className="size-5 text-muted-foreground" />
            <span className="truncate text-xs font-medium">{label}</span>
          </button>
        ))}
      </div>

      <ul className="flex flex-col">
        <Row icon={MessageSquarePlus} label="새 대화 시작" onClick={open("newRoom")} disabled={readOnly} />
        <Row icon={MessagesSquare} label="대화방 목록" value={`${roomCount}개`} onClick={open("rooms")} />
        <Row icon={BookUser} label="페르소나" onClick={open("persona")} disabled={readOnly} />
        <Row icon={BrainCircuit} label="세부기억" onClick={open("memory")} value={room.detailedMemory ? "켜짐" : undefined} />
      </ul>

      <details className="group/more border-t">
        <summary className="flex min-h-12 cursor-pointer list-none items-center justify-between px-1 text-sm font-semibold [&::-webkit-details-marker]:hidden">
          더 보기<ChevronDown aria-hidden className="size-4 text-muted-foreground group-open/more:rotate-180" />
        </summary>
        <ul className="flex flex-col">
          {!readOnly && <Row icon={Bookmark} label="다음에 계속" onClick={open("resume")} value={resumeLabel(room.resumeHint)} />}
          <Row icon={PencilLine} label="대화방 이름 변경" onClick={open("rename")} />
          <Row icon={Download} label="대화 저장 (텍스트)" onClick={run(onSaveText)} />
          <Row icon={Info} label="캐릭터 정보" href={`/character/${character.id}`} onClick={onDone} />
          {/* 대화방은 앱 상단 바(테마 버튼)를 숨기므로 여기서도 바꿀 수 있게 둔다 */}
          <ThemeRow />
          <Row icon={Eraser} label="대화 초기화" onClick={open("reset")} disabled={readOnly} />
          <Row icon={Trash2} label="대화방 삭제" onClick={open("delete")} destructive />
        </ul>
      </details>
    </div>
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
  const id = useId();
  // 방문 분석에는 고정 이름(aria-label)만 남고, 화면을 못 보는 사람에게는 값까지 읽어 준다.
  const name = { "aria-label": label, "aria-labelledby": id };
  const className = cn(
    "flex min-h-12 w-full items-center gap-3 rounded-lg px-1 text-left outline-none transition-colors hover:bg-foreground/[0.04] focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-50",
    destructive && "text-destructive",
  );
  const body = (
    <>
      <Icon aria-hidden className={cn("size-[18px] shrink-0", destructive ? "text-destructive" : "text-muted-foreground")} />
      <span id={id} className="flex min-w-0 flex-1 items-center justify-between gap-3">
        <span className="truncate text-sm">{label}</span>{" "}
        {value && <span className="shrink-0 text-xs text-muted-foreground">{value}</span>}
      </span>
    </>
  );
  return (
    <li>
      {href ? (
        <Link href={href} onClick={onClick} className={className} {...name}>
          {body}
        </Link>
      ) : (
        <button type="button" onClick={onClick} disabled={disabled} className={className} {...name}>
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
    <li className="flex min-h-12 items-center gap-3 px-1">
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
            aria-label={"테마 " + label}
            onClick={() => setTheme(value)}
            className={cn(
              "h-11 rounded-full px-3 text-xs font-medium text-muted-foreground outline-none transition-colors hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring",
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
