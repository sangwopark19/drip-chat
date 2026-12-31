"use client";

import { useRef, type KeyboardEvent, type ReactNode, type Ref } from "react";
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
  /** 좁은 화면에서 빈 입력의 '이어가기'를 아이콘으로만 보인다. */
  compact?: boolean;
  /** 빈 입력으로는 보내지 않는다. '이어가기' 버튼을 따로 둔 화면이 쓴다. */
  needsText?: boolean;
  placeholder?: string;
  /** 맨 위의 안내 */
  before?: ReactNode;
  /** 입력칸 위의 12px 한 줄 */
  details: ReactNode;
  /** 그 줄과 입력칸 사이의 추천 답장 */
  replies?: ReactNode;
  tools?: ReactNode;
  /** 화면을 못 보는 사람에게 읽어 줄 말 */
  status?: string;
  /** 입력칸 아래 */
  children?: ReactNode;
};

/**
 * 앱 웹뷰의 아랫단. 웹 대화방(chat-input.tsx)과 같은 차례로 안내 한 줄, 추천 답장, 입력칸을 둔다.
 * 전송·한글 조합·생성 중지와 배치는 공통으로 유지하고, 도구와 과금 정보만 화면별로 주입한다.
 */
export function ChatComposer({
  input, setInput, textareaRef, limit, busy, disabled, readOnly, stopping,
  onSubmit, onStop, onKeyDown, onBlur, touchNewline, compact, needsText, before, details, replies, tools, status, children,
  placeholder = "직접 답장 쓰기",
}: Props) {
  const composing = useRef(false);
  const over = input.length > limit;
  const text = !!input.trim();
  const submit = () => {
    if (!composing.current && !busy && !disabled && !readOnly && (text || !needsText)) onSubmit();
  };
  return (
    <div data-chat-composer className="relative mx-auto w-full max-w-chat shrink-0 px-[var(--catalog-gutter)] pt-2.5 pb-[max(0.5rem,env(safe-area-inset-bottom))]">
      {before}
      <div className="flex min-h-8 min-w-0 items-center justify-between gap-3 pb-1.5 text-label text-subtle">{details}</div>
      {replies}
      <div className="flex items-end gap-1">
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
          placeholder={disabled ? "지금은 메시지를 보낼 수 없어요" : placeholder}
          className="scrollbar-none field-sizing-content max-h-[min(calc(var(--room-height,100dvh)_/_4),7rem)] min-h-12 min-w-0 flex-1 resize-none rounded-3xl border border-input bg-card px-4 py-[0.6875rem] text-base leading-6 placeholder:truncate placeholder:text-subtle disabled:cursor-not-allowed"
        />
        {busy ? (
          <Button type="button" size="icon" variant="secondary" className="size-12" disabled={stopping} onClick={onStop} aria-label="생성 중지">
            {stopping ? <Loader2 className="size-5 animate-spin motion-reduce:animate-none" /> : <Square className="size-4 fill-current" />}
          </Button>
        ) : (
          <Button type="button" className="h-12 min-w-12 gap-1 px-3 disabled:bg-muted disabled:text-subtle disabled:opacity-100"
            disabled={disabled || readOnly || over || (needsText && !text)} onClick={submit} aria-label={text || needsText ? "보내기" : "이야기 이어가기"}>
            {text || needsText ? <ArrowUp className="size-5" /> : <><span className={cn("max-[349px]:sr-only", compact && "max-sm:sr-only")}>이어가기</span><ChevronsDown /></>}
          </Button>
        )}
      </div>
      {over && (
        <p role="alert" className="pt-1.5 text-sub text-destructive">
          {(input.length - limit).toLocaleString()}자를 줄여야 보낼 수 있어요 ({input.length.toLocaleString()} / {limit.toLocaleString()})
        </p>
      )}
      {children}
      <span role="status" className="sr-only">
        {stopping ? "생성을 멈추고 있어요" : status || (busy ? "답변을 생성하고 있어요" : "")}
      </span>
    </div>
  );
}
