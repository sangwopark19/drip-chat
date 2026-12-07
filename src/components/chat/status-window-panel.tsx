"use client";

import { useId, useState, useSyncExternalStore } from "react";
import { ChevronDown, ChevronUp, ClipboardList } from "lucide-react";
import type { ActiveStatusWindow, StatusWindowValues } from "@/lib/status-window";
import { cn } from "@/lib/utils";

/*
 * 고정 상태창: 제작자가 정한 항목(날짜·시간·호감도 …)의 지금 값을 대화 위에 붙여 보여 준다 (lib/status-window.ts).
 * - 접으면 한 줄(휴대폰·좁은 채팅 테스트 패널은 두 줄)로 줄여 보여 주고, 펼치면 모든 항목을 격자로 보여 준다.
 * - 접힘 상태는 방마다 이 기기에 기억한다(localStorage). 고른 적이 없으면 휴대폰은 접고 넓은 화면은 펼친다.
 * - 값은 글자로만 구분한다(색으로만 뜻을 전하지 않는다). 접혀 있어도 모든 항목이 목록(dl)에 있어 화면 낭독기가 끝까지 읽는다.
 */

const STORAGE_KEY = "areun.statusWindow";
/** 기억해 두는 방 수 (넘으면 오래된 방부터 지운다) */
const MAX_ROOMS = 200;
const WIDE_QUERY = "(min-width: 640px)";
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

function subscribeWide(onChange: () => void) {
  const query = window.matchMedia(WIDE_QUERY);
  query.addEventListener("change", onChange);
  return () => query.removeEventListener("change", onChange);
}

const isWide = () => window.matchMedia(WIDE_QUERY).matches;

function Empty() {
  return (
    <span className="text-muted-foreground">
      <span aria-hidden>—</span>
      <span className="sr-only">아직 값이 없어요</span>
    </span>
  );
}

export function StatusWindowPanel({
  statusWindow,
  values,
  storageKey,
  defaultOpen,
  className,
}: {
  statusWindow: ActiveStatusWindow;
  /** 항목 ID → 지금 값 (lib/status-window.ts의 currentStatusWindow) */
  values: StatusWindowValues;
  /** 접힘 상태를 기억할 키 (대화방 ID). 없으면 이 화면에서만 기억한다 */
  storageKey?: string;
  /** 고른 적이 없을 때의 상태 (기본: 휴대폰은 접고 넓은 화면은 펼친다) */
  defaultOpen?: boolean;
  className?: string;
}) {
  const raw = useSyncExternalStore(subscribe, readRaw, () => null);
  const wide = useSyncExternalStore(subscribeWide, isWide, () => false);
  const [local, setLocal] = useState<boolean | null>(null);
  const listId = useId();

  const chosen = storageKey ? (raw === null ? undefined : parse(raw)[storageKey]) : (local ?? undefined);
  const open = chosen ?? defaultOpen ?? wide;
  const toggle = () => (storageKey ? remember(storageKey, !open) : setLocal(!open));
  const { title, fields } = statusWindow;

  return (
    <section
      aria-label={`고정 상태창: ${title}`}
      data-state={open ? "open" : "closed"}
      className={cn("@container shrink-0 border-b border-border/60 bg-background", className)}
    >
      <div className="mx-auto flex w-full max-w-3xl items-start gap-1 py-1 pl-4 pr-2">
        <div className={cn("min-w-0 flex-1 py-1.5", open ? "flex flex-col gap-1.5" : "flex items-start gap-2")}>
          <h2 className="flex shrink-0 items-center gap-1 text-xs font-semibold leading-5 text-foreground/80">
            <ClipboardList className="size-3.5 shrink-0" aria-hidden />
            <span className={cn(!open && "max-w-28 truncate")}>{title}</span>
          </h2>
          <dl
            id={listId}
            className={
              open
                ? "grid max-h-[40dvh] grid-cols-2 gap-x-4 gap-y-1.5 overflow-y-auto @lg:grid-cols-3"
                : "line-clamp-2 min-w-0 flex-1 text-xs leading-5 @lg:line-clamp-1"
            }
          >
            {fields.map((field, index) => {
              const value = values[field.id] ?? "";
              return open ? (
                <div key={field.id} className={cn("min-w-0", [...value].length > LONG_VALUE && "col-span-full")}>
                  <dt className="text-[11px] leading-4 text-muted-foreground">{field.label}</dt>
                  <dd className="break-words text-sm leading-5">{value || <Empty />}</dd>
                </div>
              ) : (
                <div key={field.id} className="inline">
                  <dt className="inline whitespace-nowrap text-muted-foreground">{field.label}</dt>{" "}
                  <dd className="inline font-medium">{value || <Empty />}</dd>
                  {index < fields.length - 1 && (
                    <span aria-hidden className="mx-1.5 text-muted-foreground/60">
                      ·
                    </span>
                  )}
                </div>
              );
            })}
          </dl>
        </div>
        <button
          type="button"
          onClick={toggle}
          aria-expanded={open}
          aria-controls={listId}
          className="flex size-8 shrink-0 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-accent hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          {open ? <ChevronUp className="size-4" aria-hidden /> : <ChevronDown className="size-4" aria-hidden />}
          <span className="sr-only">{open ? `${title} 접기` : `${title} 모두 보기`}</span>
        </button>
      </div>
    </section>
  );
}
