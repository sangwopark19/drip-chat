"use client";

import { useId } from "react";
import { Lightbulb, PenLine, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { POINT_NAME } from "@/lib/config";
import { cn } from "@/lib/utils";
import { MessageBody } from "./message-body";

/**
 * 답변 고르기: 마지막 메시지 바로 아래에서 할 말을 고른다.
 * 첫 턴에는 제작자가 준비한 첫 마디(없으면 추천·대신 쓰기 버튼)를, 그 뒤에는 '추천'으로 받은 답변을 보여 준다.
 * 고르면 입력창에 넣기만 하고 보내지는 않는다 (크라운은 보낼 때 차감되므로 고쳐 보낼 수 있게).
 * 카드의 aria-label은 고정 문구로 두고 내용은 aria-describedby로 읽힌다 (방문 분석은 대화 화면에서 aria-label만 읽는다).
 */
export function ReplyPicker({
  items,
  source,
  helping,
  busy,
  selected,
  onPick,
  onHelper,
  onDismiss,
}: {
  items: string[];
  /** creator: 제작자가 준비한 첫 마디, helper: '추천'으로 받은 답변, none: 아직 고를 답변이 없는 첫 턴 */
  source: "creator" | "helper" | "none";
  helping: "suggest" | "impersonate" | null;
  busy: boolean;
  /** 지금 입력창 글 (고른 카드를 표시한다) */
  selected: string;
  onPick: (text: string) => void;
  onHelper: (mode: "suggest" | "impersonate") => void;
  onDismiss?: () => void;
}) {
  const id = useId();
  const loading = helping === "suggest";
  const title = loading
    ? "답변을 추천받는 중이에요"
    : source === "creator"
      ? "제작자가 준비한 첫 마디"
      : source === "helper"
        ? "이렇게 답해 볼까요?"
        : "첫 마디가 고민된다면";
  const hint = loading ? null : items.length > 0 ? "고르면 입력창에 들어가요. 고쳐서 보낼 수 있어요." : "추천을 받거나 대신 써 달라고 해 보세요.";

  return (
    <section aria-labelledby={`${id}-title`} className="flex flex-col items-end gap-2">
      <div className="flex w-full items-start justify-end gap-2 text-right">
        <div className="flex flex-col gap-0.5">
          <p id={`${id}-title`} className="text-xs font-semibold text-foreground/80">
            {title}
          </p>
          {hint && <p className="text-[11px] text-muted-foreground">{hint}</p>}
        </div>
        {onDismiss && !loading && (
          <Button variant="ghost" size="icon" className="-mr-1 -mt-1 size-7 shrink-0 text-muted-foreground" onClick={onDismiss} aria-label="추천 닫기">
            <X className="size-3.5" />
          </Button>
        )}
      </div>

      {loading ? (
        <div className="flex w-full flex-col items-end gap-2" aria-hidden>
          {[72, 58, 66].map((w) => (
            <div key={w} className="h-11 animate-pulse rounded-2xl rounded-tr-md bg-muted" style={{ width: `${w}%` }} />
          ))}
        </div>
      ) : (
        items.length > 0 && (
          <ul className="flex w-full flex-col items-end gap-2">
            {items.map((text, i) => {
              const on = selected.trim() === text.trim();
              return (
                <li key={`${i}-${text}`} className="flex max-w-[85%] justify-end">
                  <button
                    type="button"
                    aria-label={`추천 답변 ${i + 1}`}
                    aria-describedby={`${id}-${i}`}
                    disabled={busy}
                    onClick={() => onPick(text)}
                    className={cn(
                      "rounded-2xl rounded-tr-md border border-dashed border-primary/45 bg-card px-4 py-2.5 text-left transition-colors hover:border-solid hover:border-primary/70 hover:bg-primary/5 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary disabled:opacity-60",
                      on && "border-solid border-primary bg-primary/5",
                    )}
                  >
                    <div id={`${id}-${i}`}>
                      <MessageBody text={text} className="gap-1 text-sm leading-6 sm:text-[15px] sm:leading-7" />
                    </div>
                  </button>
                </li>
              );
            })}
          </ul>
        )
      )}

      {!loading && (
        <div className="flex flex-wrap items-center justify-end gap-1.5">
          <Button
            variant={source === "none" ? "default" : "outline"}
            size="sm"
            className={cn("h-8 rounded-full px-3 text-xs", source === "none" && "bg-brand text-white")}
            disabled={busy || helping !== null}
            onClick={() => onHelper("suggest")}
            aria-label={source === "none" ? "추천 받기" : "다른 답변 추천받기"}
          >
            <Lightbulb className="size-3.5" />
            {source === "none" ? "추천 받기" : "다른 답변 추천받기"}
          </Button>
          <Button
            variant="outline"
            size="sm"
            className="h-8 rounded-full px-3 text-xs"
            disabled={busy || helping !== null}
            onClick={() => onHelper("impersonate")}
            aria-label="대신 써 주기"
          >
            <PenLine className="size-3.5" />
            {helping === "impersonate" ? "쓰는 중…" : "대신 써 주기"}
          </Button>
          <span className="px-1 text-[11px] text-muted-foreground">{POINT_NAME} 차감 없음</span>
        </div>
      )}
    </section>
  );
}
