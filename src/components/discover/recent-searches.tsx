"use client";

import { useEffect, useSyncExternalStore } from "react";
import Link from "next/link";
import { X } from "lucide-react";
import { SearchSection } from "@/components/discover/search-section";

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

/** 최근 검색어 (이 기기에만 저장). 검색 화면 묶음 모양(SearchSection)에 흰 테두리 칩으로 보여 준다 */
export function RecentSearches() {
  const raw = useSyncExternalStore(subscribe, readRaw, () => null);
  const list = raw === null ? [] : parse(raw);

  return (
    <SearchSection
      title="최근 검색어"
      aside={
        list.length > 0 && (
          <button type="button" onClick={() => write([])} className="shrink-0 text-xs text-muted-foreground hover:text-foreground lg:text-sm">
            전체 삭제
          </button>
        )
      }
    >
      {raw === null ? (
        <div className="h-9" />
      ) : list.length === 0 ? (
        <p className="text-sm text-muted-foreground/80">최근 검색한 기록이 없어요.</p>
      ) : (
        <ul className="flex flex-wrap gap-2">
          {list.map((q) => (
            <li
              key={q}
              className="flex items-center rounded-full border border-border/70 bg-card pl-3.5 text-sm shadow-[0_1px_2px_rgb(0_0_0/0.03)] transition hover:border-border"
            >
              <Link href={`/search?q=${encodeURIComponent(q)}`} prefetch={false} className="max-w-40 truncate py-1.5 hover:text-primary">
                {q}
              </Link>
              <button
                type="button"
                onClick={() => write(parse(readRaw()).filter((v) => v !== q))}
                aria-label={`${q} 삭제`}
                className="ml-0.5 flex size-8 items-center justify-center rounded-full text-muted-foreground hover:text-foreground"
              >
                <X className="size-3.5" />
              </button>
            </li>
          ))}
        </ul>
      )}
    </SearchSection>
  );
}
