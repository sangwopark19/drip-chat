"use client";

import { useRef, type KeyboardEvent, type ReactElement, type ReactNode, type Ref } from "react";
import { ArrowUp, ChevronsDown, Loader2, Square } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

type Props = {
  input: string;
  setInput: (text: string) => void;
  textareaRef?: Ref<HTMLTextAreaElement>;
  limit: number;
  busy: boolean;
  stopping: boolean;
  disabled: boolean;
  readOnly?: boolean;
  onSubmit: () => void;
  onStop: () => void;
  onKeyDown?: (event: KeyboardEvent<HTMLTextAreaElement>) => boolean;
  onBlur?: () => void;
  /** 터치 키보드에서는 줄바꿈을 허용한다. */
  touchNewline?: boolean;
  compact?: boolean;
  before?: ReactNode;
  tools?: ReactNode;
  afterInput?: ReactNode;
  sendHint?: (button: ReactElement) => ReactNode;
  details: ReactNode;
  status?: string;
  children?: ReactNode;
};

/** 전송·한글 조합·생성 중지와 배치는 공통으로 유지한다. 도구와 과금 정보만 환경별로 주입한다. */
export function ChatComposer({
  input, setInput, textareaRef, limit, busy, disabled, readOnly, stopping,
  onSubmit, onStop, onKeyDown, onBlur, touchNewline, compact, before, tools,
  afterInput, sendHint, details, status, children,
}: Props) {
  const composing = useRef(false);
  const over = input.length > limit;
  const submit = () => {
    if (!composing.current && !busy && !disabled && !readOnly) onSubmit();
  };
  const send = (
    <Button
      type="button"
      className={cn("h-10 min-w-10 shrink-0 gap-1 rounded-full px-2.5", input.trim() && "size-10 p-0")}
      disabled={disabled || readOnly || over}
      onClick={submit}
      aria-label={input.trim() ? "보내기" : "이야기 이어가기"}
    >
      {input.trim() ? <ArrowUp className="size-5" /> : <><span className={cn("max-[349px]:sr-only", compact && "max-sm:sr-only")}>이어가기</span><ChevronsDown /></>}
    </Button>
  );
  return (
    <div data-chat-composer className="mx-auto w-[calc(100%_-_24px)] max-w-[750px] shrink-0 pb-[max(env(safe-area-inset-bottom),0.75rem)] pt-[5px] sm:w-[calc(100%_-_28px)] sm:pt-1.5">
      <div className="relative rounded-[18px] border bg-card px-1.5 py-1 focus-within:border-primary sm:px-2 sm:py-[5px]">
        {before}
        <div className="flex items-center gap-px sm:gap-[3px]">
          {tools}
          <textarea
            ref={textareaRef}
            value={input}
            disabled={disabled}
            readOnly={readOnly}
            onChange={e => setInput(e.target.value)}
            onCompositionStart={() => { composing.current = true; }}
            onCompositionEnd={() => { composing.current = false; }}
            onBlur={() => { composing.current = false; onBlur?.(); }}
            onKeyDown={e => {
              if (composing.current || e.nativeEvent.isComposing || e.nativeEvent.keyCode === 229) return;
              const enter = e.key === "Enter" && !e.shiftKey;
              if (enter && touchNewline && !matchMedia("(pointer:fine)").matches) return;
              if (enter && e.repeat) {
                e.preventDefault();
                return;
              }
              if (onKeyDown?.(e)) return;
              if (enter) {
                e.preventDefault();
                submit();
              }
            }}
            rows={1}
            aria-label="메시지 입력"
            placeholder={disabled ? "지금은 메시지를 보낼 수 없어요" : "직접 답장 쓰기"}
            className="field-sizing-content max-h-[min(calc(var(--room-height,100dvh)_/_4),10rem)] min-h-11 min-w-0 flex-1 resize-none bg-transparent px-1.5 py-2.5 text-base leading-6 outline-none placeholder:truncate placeholder:text-muted-foreground disabled:cursor-not-allowed sm:px-2.5"
          />
          {afterInput}
          {busy ? (
            <Button type="button" size="icon" variant="secondary" className="size-10 shrink-0 rounded-full" disabled={stopping} onClick={onStop} aria-label="생성 중지">
              {stopping ? <Loader2 className="animate-spin motion-reduce:animate-none" /> : <Square className="size-4 fill-current" />}
            </Button>
          ) : sendHint ? sendHint(send) : send}
        </div>
        <div className="flex min-h-8 min-w-0 items-center justify-between gap-1 px-1.5 text-[13px] sm:min-h-[33px] sm:px-2 sm:text-sm">
          {details}
        </div>
        {over && (
          <p role="alert" className="px-2 py-1 text-xs text-destructive">
            {(input.length - limit).toLocaleString()}자를 줄여야 보낼 수 있어요 ({input.length.toLocaleString()} / {limit.toLocaleString()})
          </p>
        )}
        <span role="status" className="sr-only">
          {stopping ? "생성을 멈추고 있어요" : status || (busy ? "답변을 생성하고 있어요" : "")}
        </span>
      </div>
      {children}
    </div>
  );
}
