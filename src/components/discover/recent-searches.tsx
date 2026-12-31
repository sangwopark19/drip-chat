"use client";

import { useEffect, useSyncExternalStore } from "react";
import Link from "next/link";
import { X } from "lucide-react";
import { CHIP_BOX, ChipPill, ChipRow } from "@/components/ui/chip";

const STORAGE_KEY = "drip.recentSearches";
const MAX_RECENT = 10;
const listeners = new Set<() => void>();

function readRaw() {
  try {
    return window.localStorage.getItem(STORAGE_KEY) ?? "";
  } catch {
    return "";
  }
}

function parse(raw: string): string[] {
  try {
    const value = JSON.parse(raw || "[]");
    return Array.isArray(value) ? value.filter((v): v is string => typeof v === "string") : [];
  } catch {
    return [];
  }
}

function write(list: string[]) {
  try {
    if (list.length) window.localStorage.setItem(STORAGE_KEY, JSON.stringify(list));
    else window.localStorage.removeItem(STORAGE_KEY);
  } catch {
    // 저장소를 쓸 수 없는 환경이면 기록하지 않는다.
  }
  for (const l of listeners) l();
}

function subscribe(onChange: () => void) {
  listeners.add(onChange);
  window.addEventListener("storage", onChange);
  return () => {
    listeners.delete(onChange);
    window.removeEventListener("storage", onChange);
  };
}

/** 검색 결과 화면에 두면 검색어를 이 기기의 최근 검색어에 남긴다 */
export function RememberSearch({ query }: { query: string }) {
  useEffect(() => {
    if (!query) return;
    const list = parse(readRaw()).filter((q) => q.toLowerCase() !== query.toLowerCase());
    write([query, ...list].slice(0, MAX_RECENT));
  }, [query]);
  return null;
}

/** 최근 검색어 (이 기기에만 저장). 기록이 있을 때만 검색창 아래 한 줄로 보인다 */
export function RecentSearches() {
  const raw = useSyncExternalStore(subscribe, readRaw, () => "");
  const list = parse(raw);
  if (!list.length) return null;
  return (
    <ChipRow label="최근 검색어" className="mt-1">
      {list.map((q) => (
        <span key={q} className="relative flex shrink-0 items-center">
          <Link href={`/search?q=${encodeURIComponent(q)}`} prefetch={false} className={CHIP_BOX}>
            <ChipPill className="pr-10"><span className="max-w-40 truncate">{q}</span></ChipPill>
          </Link>
          <button type="button" onClick={() => write(parse(readRaw()).filter((v) => v !== q))} aria-label={`${q} 삭제`}
            className="absolute right-0 grid size-11 place-items-center rounded-full text-muted-foreground hover:text-foreground focus-visible:-outline-offset-4">
            <X aria-hidden className="size-3.5" />
          </button>
        </span>
      ))}
      <button type="button" onClick={() => write([])} className="min-h-11 shrink-0 px-2 text-sub text-subtle hover:text-foreground">모두 지우기</button>
    </ChipRow>
  );
}
