"use client";

import { useEffect, useSyncExternalStore } from "react";
import Link from "next/link";
import { Clock, X } from "lucide-react";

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

/** 최근 검색어 (이 기기에만 저장) */
export function RecentSearches() {
  const raw = useSyncExternalStore(subscribe, readRaw, () => null);
  const list = raw === null ? [] : parse(raw);

  return (
    <section className="flex flex-col gap-3">
      <div className="flex items-center justify-between">
        <h2 className="text-sm font-semibold text-muted-foreground">최근 검색어</h2>
        {list.length > 0 && (
          <button type="button" onClick={() => write([])} className="text-xs text-muted-foreground hover:text-foreground">
            전체 삭제
          </button>
        )}
      </div>
      {raw === null ? (
        <div className="h-8" />
      ) : list.length === 0 ? (
        <p className="text-sm text-muted-foreground/80">최근 검색한 기록이 없어요.</p>
      ) : (
        <ul className="flex flex-wrap gap-2">
          {list.map((q) => (
            <li key={q} className="flex items-center rounded-full border border-border/70 bg-card pl-3 text-sm">
              <Link href={`/search?q=${encodeURIComponent(q)}`} prefetch={false} className="flex items-center gap-1.5 py-1.5">
                <Clock className="size-3.5 text-muted-foreground" />
                <span className="max-w-40 truncate">{q}</span>
              </Link>
              <button
                type="button"
                onClick={() => write(parse(readRaw()).filter((v) => v !== q))}
                aria-label={`${q} 삭제`}
                className="flex size-7 items-center justify-center rounded-full text-muted-foreground hover:text-foreground"
              >
                <X className="size-3.5" />
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
