"use client";

import { useMemo, useState, type KeyboardEvent } from "react";
import { RefreshCw, X } from "lucide-react";
import { toast } from "sonner";
import { IMAGE_KEYWORD_MAX_LENGTH, IMAGE_KEYWORDS_MAX } from "./constants";
import { recommendKeywords } from "./keywords";

const RECOMMEND_SIZE = 10;

/** 「2 어떤 장면인가요?」(키워드로): 키워드를 적어 Enter로 넣거나 추천 키워드를 눌러 고른다 */
export function KeywordForm({ keywords, onChange }: { keywords: string[]; onChange: (keywords: string[]) => void }) {
  const [text, setText] = useState("");
  const [seed, setSeed] = useState(0.42);
  const recommended = useMemo(() => recommendKeywords(RECOMMEND_SIZE, seed, keywords), [seed, keywords]);

  function add(keyword: string) {
    const value = keyword.trim().replace(/^#\s*/, "").slice(0, IMAGE_KEYWORD_MAX_LENGTH);
    if (!value || keywords.includes(value)) return;
    if (keywords.length >= IMAGE_KEYWORDS_MAX) return void toast.info(`키워드는 ${IMAGE_KEYWORDS_MAX}개까지 고를 수 있어요`);
    onChange([...keywords, value]);
  }

  function onKey(e: KeyboardEvent<HTMLInputElement>) {
    if (e.nativeEvent.isComposing || e.key !== "Enter") return;
    e.preventDefault();
    add(text);
    setText("");
  }

  return (
    <div className="flex flex-col gap-3.5 rounded-2xl border border-border bg-card p-4">
      <div className="flex min-h-11 flex-wrap items-center gap-1.5 rounded-xl bg-background px-2 py-1.5">
        {keywords.map((k) => (
          <button
            key={k}
            type="button"
            onClick={() => onChange(keywords.filter((x) => x !== k))}
            aria-label={`${k} 빼기`}
            className="flex h-8 items-center gap-1 rounded-lg bg-primary/15 px-2 text-sm text-primary"
          >
            {k}
            <X className="size-3" />
          </button>
        ))}
        <input
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={onKey}
          onBlur={() => {
            add(text);
            setText("");
          }}
          maxLength={IMAGE_KEYWORD_MAX_LENGTH}
          placeholder={keywords.length ? "더 적고 Enter" : "예: 은발, 정장, 비 오는 거리 — 적고 Enter"}
          aria-label="키워드 입력"
          className="h-8 min-w-40 flex-1 bg-transparent px-1 text-base outline-none placeholder:text-muted-foreground"
        />
        <span className="px-1 text-xs tabular-nums text-muted-foreground">
          {keywords.length}/{IMAGE_KEYWORDS_MAX}
        </span>
      </div>
      <div className="flex flex-col gap-2">
        <div className="flex items-center gap-2">
          <span className="text-sm font-semibold text-muted-foreground">이런 키워드는 어때요?</span>
          <button
            type="button"
            onClick={() => setSeed(Math.random())}
            aria-label="다른 키워드 보기"
            className="flex size-7 items-center justify-center rounded-md text-muted-foreground hover:bg-accent hover:text-foreground"
          >
            <RefreshCw className="size-3.5" />
          </button>
        </div>
        <div className="flex flex-wrap gap-1.5">
          {recommended.map((k) => (
            <button
              key={k}
              type="button"
              onClick={() => add(k)}
              className="h-8 rounded-lg border border-border px-2.5 text-sm text-muted-foreground transition-colors hover:border-primary/50 hover:text-foreground"
            >
              + {k}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
