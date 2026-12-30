"use client";

import { useCallback, useId, useMemo, useState, useSyncExternalStore, type Ref } from "react";
import { ChevronDown, ChevronUp, ClipboardList, Slash } from "lucide-react";
import { StatusTemplateView } from "@/components/chat/status-template-view";
import { commandByName, type PublicCommand } from "@/lib/chat-commands";
import { statusWindowKey, statusWindowKeyId, type StatusWindowDisplay, type StatusWindowValues } from "@/lib/status-window";
import { cn } from "@/lib/utils";

/*
 * 고정 상태창: 제작자가 정한 항목(날짜·시간·호감도 …)의 지금 값을 마지막 답변 아래 또는 상단에 카드로 보여 준다 (lib/status-window.ts).
 *   답변을 다 읽은 자리에서 상태를 보게 하는 다른 플랫폼의 익숙한 순서다. 대화와 함께 스크롤되어 읽는 칸을 차지하지 않는다.
 * - 접으면 한 줄(휴대폰·좁은 채팅 테스트 패널은 두 줄)로 줄여 보여 주고, 펼치면 모든 항목을 격자로 보여 준다.
 * - 접힘 상태는 방과 위치마다 이 기기에 기억한다(localStorage). 상단의 기본값은 접힘이다.
 * - 값은 글자로만 구분한다(색으로만 뜻을 전하지 않는다). 접혀 있어도 모든 항목이 목록(dl)에 있어 화면 낭독기가 끝까지 읽는다.
 * - 제작자가 HTML로 꾸몄으면(design) 펼친 모양 대신 그 디자인을 그린다(components/chat/status-template-view.tsx). 접힌 한 줄은 그대로다.
 * - 단축어 버튼 묶음(buttons)과 디자인 안의 단축어 버튼은 누르면 입력창에 그 단축어를 넣는다(onCommand). 바로 보내지 않는다.
 */

const STORAGE_KEY = "areun.statusWindow";
/** 기억해 두는 방 수 (넘으면 오래된 방부터 지운다) */
const MAX_ROOMS = 200;
/** 펼친 격자에서 이보다 긴 값은 한 줄을 다 쓴다 */
const LONG_VALUE = 24;

const listeners = new Set<() => void>();

function readRaw() {
  try {
    return window.localStorage.getItem(STORAGE_KEY) ?? "";
  } catch {
    return "";
  }
}

function parse(raw: string): Record<string, boolean> {
  try {
    const value: unknown = JSON.parse(raw || "{}");
    if (!value || typeof value !== "object" || Array.isArray(value)) return {};
    return Object.fromEntries(Object.entries(value).filter((entry): entry is [string, boolean] => typeof entry[1] === "boolean"));
  } catch {
    return {};
  }
}

function remember(key: string, open: boolean) {
  const saved = parse(readRaw());
  // 방금 바꾼 방을 맨 뒤로 보내고 오래된 방부터 지운다.
  delete saved[key];
  saved[key] = open;
  const keys = Object.keys(saved);
  for (const old of keys.slice(0, Math.max(0, keys.length - MAX_ROOMS))) delete saved[old];
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(saved));
  } catch {
    // 저장소를 쓸 수 없는 환경이면 이번 화면에서만 바뀐다.
  }
  for (const listener of listeners) listener();
}

function subscribe(onChange: () => void) {
  listeners.add(onChange);
  window.addEventListener("storage", onChange);
  return () => {
    listeners.delete(onChange);
    window.removeEventListener("storage", onChange);
  };
}

/** 게임에서만 수치의 의미를 붙인다. 저장·AI 입력에는 단위 없이 정수만 쓴다. */
function gameValue(id: string, raw: string, limits: StatusWindowDisplay["gameLimits"]) {
  if (!limits || !raw) return raw;
  if (id === "gameQuest") return raw === "1" ? "완료" : "진행 중";
  if (id.startsWith("gameStat")) return `${raw} / ${limits.maxima[id]}`;
  if (id.startsWith("gameItem")) return `${raw}개`;
  if (id === "gameXp") return `${raw} / ${(Math.floor(Number(raw) / limits.xpPerLevel) + 1) * limits.xpPerLevel}`;
  return raw;
}

function Empty() {
  return (
    <span className="text-muted-foreground">
      <span aria-hidden>—</span>
      <span className="sr-only">아직 값이 없어요</span>
    </span>
  );
}

export function StatusWindowPanel({
  ref,
  statusWindow,
  values,
  storageKey,
  defaultOpen,
  pinned = false,
  commands = [],
  onCommand,
  className,
}: {
  /** 카드(section) 요소 (대화방이 따라가기 멈출 위치를 잴 때 쓴다) */
  ref?: Ref<HTMLElement>;
  statusWindow: StatusWindowDisplay;
  /** 항목 ID → 지금 값 (lib/status-window.ts의 currentStatusWindow) */
  values: StatusWindowValues;
  /** 접힘 상태를 기억할 키 (대화방 ID). 없으면 이 화면에서만 기억한다 */
  storageKey?: string;
  /** 고른 적이 없을 때의 상태 (기본: 펼친다) */
  defaultOpen?: boolean;
  pinned?: boolean;
  /** 이 작품 단축어 (디자인의 data-command 이름을 찾는다) */
  commands?: readonly PublicCommand[];
  /** 단축어 버튼을 누르면 입력창에 넣을 명령(/기록확인)을 받는다. 없으면 버튼이 눌리지 않는다 (미리보기·읽기 전용) */
  onCommand?: (command: string) => void;
  className?: string;
}) {
  const raw = useSyncExternalStore(subscribe, readRaw, () => null);
  const [local, setLocal] = useState<boolean | null>(null);
  // 접었다 다시 펼쳐도 독자가 끈 효과가 자동 재생되지 않게 패널에서 기억한다.
  const [motionStopped, setMotionStopped] = useState(false);
  const listId = useId();

  const chosen = storageKey && raw !== null ? parse(raw)[storageKey] : undefined;
  const [fallback, setFallback] = useState<string | undefined>();
  const open = chosen ?? (fallback === storageKey ? local : null) ?? defaultOpen ?? true;
  const toggle = () => {
    if (storageKey) remember(storageKey, !open);
    setFallback(storageKey);
    setLocal(!open);
  };
  const { title, fields, design, buttons } = statusWindow;

  // 디자인의 {{항목 이름}} → 지금 값 (상태창 태그와 같은 규칙으로 띄어쓰기·대소문자를 맞춘다)
  const lookup = useMemo(() => {
    const byKey = new Map(fields.map((field) => [statusWindowKeyId(field.key), field.id]));
    return (name: string) => {
      const id = byKey.get(statusWindowKeyId(statusWindowKey(name)));
      // 항목 ID는 제작자가 정한 글이라 객체 기본 키(constructor 등)를 값으로 집지 않게 자기 키만 본다.
      return id && Object.hasOwn(values, id) ? values[id] : undefined;
    };
  }, [fields, values]);
  const resolveCommand = useCallback((name: string) => commandByName(name, commands), [commands]);

  return (
    <section
      ref={ref}
      aria-label={`고정 상태창: ${title}`}
      data-state={open ? "open" : "closed"}
      // relative: 접기 단추의 sr-only 이름(절대 위치)을 이 카드 안에 가둔다. 없으면 기준이 페이지가 되어,
      // 긴 대화의 스크롤 칸 맨 아래에 있는 카드에서 그 이름이 페이지 끝을 늘려 화면 전체가 아래로 스크롤된다.
      className={cn("@container relative shrink-0 overflow-hidden rounded-2xl border border-border/60 bg-card", pinned && "overflow-clip", className)}
    >
      <div className="flex w-full items-start gap-1 py-1 pl-4 pr-2">
        <div className={cn("min-w-0 flex-1 py-1.5", open ? "flex flex-col gap-1.5" : "flex items-start gap-2")}>
          <h2 className="flex shrink-0 items-center gap-1 text-xs font-semibold leading-5 text-foreground/80">
            <ClipboardList className="size-3.5 shrink-0" aria-hidden />
            <span className={cn(!open && "max-w-28 truncate")}>{title}</span>
          </h2>
          {/* 접거나 위치를 바꿔도 HTML 탭과 details의 DOM은 유지한다. */}
          {(design || buttons) && (
            <div id={open ? listId : undefined} className={cn("min-w-0 flex-col gap-2.5", open ? "flex" : "hidden")}>
              {design ? (
                <StatusTemplateView
                  nodes={design}
                  lookup={lookup}
                  resolveCommand={resolveCommand}
                  onCommand={onCommand}
                  stopped={motionStopped}
                  onStopChange={setMotionStopped}
                />
              ) : (
                <FieldGrid fields={fields} values={values} />
              )}
              {buttons && <ButtonGroups groups={buttons} onCommand={onCommand} />}
            </div>
          )}
          {(!open || !(design || buttons)) && (
            <dl
              id={listId}
              className={
                open
                  ? "grid grid-cols-2 gap-x-4 gap-y-1.5 @lg:grid-cols-3"
                  : cn("min-w-0 flex-1 text-xs leading-5 @lg:line-clamp-1", pinned ? "line-clamp-1" : "line-clamp-2")
              }
            >
              {fields.map((field, index) => {
                const value = gameValue(field.id, values[field.id] ?? "", statusWindow.gameLimits);
                return open ? (
                  <div key={field.id} className={cn("min-w-0", [...value].length > LONG_VALUE && "col-span-full")}>
                    <dt className="text-xs leading-4 text-muted-foreground">{field.label}</dt>
                    <dd className="break-words text-sm leading-5">{value || <Empty />}</dd>
                  </div>
                ) : (
                  <div key={field.id} className="inline">
                    <dt className="inline whitespace-nowrap text-muted-foreground">{field.label}</dt>{" "}
                    <dd className="inline font-medium">{value || <Empty />}</dd>
                    {index < fields.length - 1 && (
                      <span aria-hidden className="mx-1.5 text-subtle">
                        ·
                      </span>
                    )}
                  </div>
                );
              })}
            </dl>
          )}
        </div>
        <button
          type="button"
          onClick={toggle}
          aria-expanded={open}
          aria-controls={listId}
          className="sticky top-0 flex size-8 shrink-0 items-center justify-center rounded-full after:absolute after:-inset-1.5 bg-card text-muted-foreground transition-colors hover:bg-accent hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          {open ? <ChevronUp className="size-4" aria-hidden /> : <ChevronDown className="size-4" aria-hidden />}
          <span className="sr-only">{open ? `${title} 접기` : `${title} 모두 보기`}</span>
        </button>
      </div>
    </section>
  );
}

/** 펼친 기본 모양 (항목 이름 · 값 격자). 단축어 버튼 묶음과 함께 그릴 때 쓴다 */
function FieldGrid({ fields, values }: { fields: StatusWindowDisplay["fields"]; values: StatusWindowValues }) {
  return (
    <dl className="grid grid-cols-2 gap-x-4 gap-y-1.5 @lg:grid-cols-3">
      {fields.map((field) => {
        const value = values[field.id] ?? "";
        return (
          <div key={field.id} className={cn("min-w-0", [...value].length > LONG_VALUE && "col-span-full")}>
            <dt className="text-xs leading-4 text-muted-foreground">{field.label}</dt>
            <dd className="break-words text-sm leading-5">{value || <Empty />}</dd>
          </div>
        );
      })}
    </dl>
  );
}

/** 단축어 버튼 묶음: 누르면 입력창에 그 단축어를 넣는다 */
function ButtonGroups({ groups, onCommand }: { groups: NonNullable<StatusWindowDisplay["buttons"]>; onCommand?: (command: string) => void }) {
  return (
    <div className="flex flex-col gap-2">
      {groups.map((group) => (
        <div key={group.id} role="group" aria-label={group.label || "단축어"} className="flex min-w-0 flex-wrap items-center gap-1.5">
          {group.label && <span className="mr-0.5 shrink-0 text-xs font-semibold text-muted-foreground">{group.label}</span>}
          {group.commands.map((command) => (
            <button
              key={command.id}
              type="button"
              disabled={!onCommand}
              onClick={() => onCommand?.(`/${command.name}`)}
              title={command.description || `/${command.name} 단축어를 입력창에 넣어요`}
              className="inline-flex h-7 items-center gap-0.5 rounded-full border border-border bg-background px-2.5 text-xs font-medium text-foreground transition-colors enabled:hover:border-primary/50 enabled:hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-default"
            >
              <Slash className="size-3 text-primary" aria-hidden />
              {command.name}
            </button>
          ))}
        </div>
      ))}
    </div>
  );
}
