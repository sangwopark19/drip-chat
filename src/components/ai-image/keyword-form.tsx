"use client";

import { useMemo, useState, type KeyboardEvent } from "react";
import { RefreshCw, X } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { IMAGE_KEYWORD_MAX_LENGTH, IMAGE_KEYWORDS_MAX } from "./constants";
import { recommendKeywords } from "./keywords";
import { OptionLabel } from "./option-pickers";

const RECOMMEND_SIZE = 10;

/** 일반 생성 (투킷과 같은 배치): 키워드 입력·「추가」, 고른 키워드, 추천 키워드·새로 받기 */
export function KeywordForm({ keywords, onChange }: { keywords: string[]; onChange: (keywords: string[]) => void }) {
  const [text, setText] = useState("");
  const [seed, setSeed] = useState(0.42);
  const recommended = useMemo(() => recommendKeywords(RECOMMEND_SIZE, seed, keywords), [seed, keywords]);

  function add(keyword: string) {
    const value = keyword.trim().replace(/^#\s*/, "").slice(0, IMAGE_KEYWORD_MAX_LENGTH);
    if (!value || keywords.includes(value)) return;
    if (keywords.length >= IMAGE_KEYWORDS_MAX) return void toast.info(`최대 ${IMAGE_KEYWORDS_MAX}개의 키워드를 등록할 수 있어요`);
    onChange([...keywords, value]);
  }

  function submit() {
    add(text);
    setText("");
  }

  function onKey(e: KeyboardEvent<HTMLInputElement>) {
    if (e.nativeEvent.isComposing || e.key !== "Enter") return;
    e.preventDefault();
    submit();
  }

  return (
    <div className="flex w-full flex-col gap-6">
      <div className="flex flex-col gap-6">
        <div className="flex flex-col gap-4">
          <OptionLabel hint={`최대 ${IMAGE_KEYWORDS_MAX}개의 키워드를 등록할 수 있어요`}>키워드 입력</OptionLabel>
          <div className="flex items-center gap-3">
            <input
              value={text}
              onChange={(e) => setText(e.target.value)}
              onKeyDown={onKey}
              maxLength={IMAGE_KEYWORD_MAX_LENGTH}
              placeholder="엔터로 키워드를 등록해 주세요"
              aria-label="키워드 입력"
              className="h-12 w-full min-w-0 rounded-lg border border-border bg-secondary px-3 text-base outline-none placeholder:text-muted-foreground focus-visible:border-primary"
            />
            <Button type="button" variant="secondary" onClick={submit} className="h-12 px-3 text-base font-semibold text-muted-foreground">
              추가
            </Button>
          </div>
        </div>
        {keywords.length > 0 && (
          <div className="flex flex-wrap gap-2">
            {keywords.map((k) => (
              <button
                key={k}
                type="button"
                onClick={() => onChange(keywords.filter((x) => x !== k))}
                aria-label={`${k} 빼기`}
                className="flex items-center gap-1 rounded-lg bg-primary/15 p-1.5 text-sm text-primary"
              >
                # {k}
                <X className="size-3" />
              </button>
            ))}
          </div>
        )}
        <span className="self-end text-xs tabular-nums text-muted-foreground">
          {keywords.length} / {IMAGE_KEYWORDS_MAX}
        </span>
      </div>

      <div className="flex w-full flex-col gap-4">
        <div className="flex items-center gap-2">
          <span className="text-base font-medium">추천 키워드</span>
          <button
            type="button"
            onClick={() => setSeed(Math.random())}
            aria-label="추천 키워드 새로 받기"
            className="flex size-7 items-center justify-center rounded-md border border-border bg-secondary text-muted-foreground hover:text-foreground"
          >
            <RefreshCw className="size-3.5" />
          </button>
        </div>
        <div className="flex flex-wrap gap-2">
          {recommended.map((k) => (
            <button
              key={k}
              type="button"
              onClick={() => add(k)}
              className="rounded-lg bg-secondary p-1.5 text-sm text-muted-foreground transition-transform hover:text-foreground active:scale-[0.97]"
            >
              # {k}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
