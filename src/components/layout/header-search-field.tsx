"use client";

import { useRef, useState, useTransition } from "react";
import Form from "next/form";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Loader2, Search, X } from "lucide-react";
import { cn } from "@/lib/utils";

/** 검색 화면(app/(main)/search/page.tsx)과 같은 최대 길이 */
const MAX_QUERY_LENGTH = 50;

/**
 * 상단바 검색창 입력. 검색 화면에서는 지금 검색어를 채워 두고(데스크톱은 이 창 하나로 검색한다), 검색어가 없으면 이 창에 바로 입력하게 한다.
 * 다른 화면으로 옮기면 비운다. 검색어 정리는 검색 화면의 normalizeQuery와 같게 공백을 줄이고 50자로 자른다.
 */
export function HeaderSearchField({ className }: { className?: string }) {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const onSearch = pathname === "/search";
  const q = onSearch ? (searchParams.get("q") ?? "").replaceAll(/\s+/g, " ").trim().slice(0, MAX_QUERY_LENGTH) : "";
  // 검색어나 화면이 바뀌면 입력값을 새로 채운다
  return <SearchFieldForm key={`${onSearch ? "s" : "o"}:${q}`} className={className} initial={q} autoFocus={onSearch && !q} />;
}

/** 검색어를 읽기 전(정적 껍데기)에 보이는 같은 모양의 빈 검색창 */
export function SearchFieldForm({ className, initial = "", autoFocus, mobile }: { className?: string; initial?: string; autoFocus?: boolean; mobile?: boolean }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [value, setValue] = useState(initial);
  const inputRef = useRef<HTMLInputElement>(null);
  const SearchIcon = pending ? Loader2 : Search;
  const submitted = useRef("");
  return (
    <Form action="/search" role="search" className={cn("relative", className)} aria-busy={pending} onSubmit={event => {
      event.preventDefault();
      const query = new URLSearchParams({ q: value }).toString();
      if (pending && submitted.current === query) return;
      submitted.current = query;
      start(() => router.push("/search?" + query));
    }}>
      <SearchIcon aria-hidden className={cn("pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground", pending && "motion-safe:animate-spin text-primary")} />
      <input
        ref={inputRef}
        name="q"
        type="search"
        value={value}
        onChange={(e) => setValue(e.target.value)}
        autoFocus={autoFocus}
        maxLength={MAX_QUERY_LENGTH}
        enterKeyHint="search"
        autoComplete="off"
        aria-label="캐릭터·제작자 검색"
        placeholder={mobile ? "캐릭터 이름, 소개, 태그, 제작자 닉네임" : "캐릭터 이름, 태그, 제작자 검색"}
        className={cn("h-10 w-full rounded-full border border-transparent bg-muted pl-10 pr-10 text-sm outline-none transition placeholder:text-muted-foreground hover:border-border focus:border-primary/50 focus:ring-2 focus:ring-primary/15 [&::-webkit-search-cancel-button]:appearance-none", mobile && "h-12 text-base placeholder:text-[15px]")}
      />
      {value && (
        <button
          type="button"
          onClick={() => {
            setValue("");
            inputRef.current?.focus();
          }}
          aria-label="검색어 지우기"
          className="absolute right-1 top-1/2 flex size-9 -translate-y-1/2 items-center justify-center rounded-full text-muted-foreground transition hover:bg-accent hover:text-foreground"
        >
          <X aria-hidden className="size-4" />
        </button>
      )}
    </Form>
  );
}
