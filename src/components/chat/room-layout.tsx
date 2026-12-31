"use client";

import type { ReactNode } from "react";
import { FaceImg } from "@/components/common/face-img";
import { BUBBLE_COLORS } from "@/lib/config";
import type { FaceFrame } from "@/lib/face-frame";
import { cn } from "@/lib/utils";
import { MessageBody } from "./message-body";
import type { TextSize } from "./settings-store";

// 앱 웹뷰 대화방의 틀. 웹 대화방의 틀(story-layout.tsx)과 같은 값을 쓴다. 그 파일은 Next 링크를 불러와 앱 묶음에 넣지 못한다.
export function RoomHeader({ children }: { children: ReactNode }) {
  return <header className="sticky top-0 z-10 flex h-14 shrink-0 items-center gap-2.5 border-b bg-background px-1.5 box-content sm:px-3">{children}</header>;
}

/** 머리 한 줄의 44px 아이콘 버튼 */
export const BAR_BUTTON = "grid size-11 shrink-0 place-items-center rounded-full active:bg-muted";

export function RoomTitle({ name, avatar, face, subtitle }: { name: string; avatar?: string; face?: FaceFrame; subtitle?: string }) {
  return (
    <>
      <FaceImg src={avatar} face={face} name={name} className="size-[2.125rem]" />
      <span className="min-w-0">
        <span className="block truncate text-base leading-snug font-bold">{name}</span>
        {subtitle && <span className="block truncate text-label text-subtle">{subtitle}</span>}
      </span>
    </>
  );
}

const READER_SIZE: Record<TextSize, string> = {
  sm: "text-sm sm:text-[15px]",
  md: "text-base sm:text-[17px]",
  lg: "text-lg sm:text-[19px]",
};

export function readerTextClass(size: TextSize = "md") {
  return cn(READER_SIZE[size], "leading-[1.68] tracking-[-.012em] [text-wrap:pretty] [word-break:normal]");
}

export function ReadingColumn({ className, children }: { className?: string; children: ReactNode }) {
  return (
    <div className={cn("mx-auto flex w-full max-w-chat min-w-0 flex-col gap-5 px-[var(--catalog-gutter)] pt-5 pb-6 break-words", className)}>
      {children}
    </div>
  );
}

export function UserBubble({ text, children, bubbleClass = BUBBLE_COLORS[0].className, textClassName }: {
  text: string;
  children?: ReactNode;
  bubbleClass?: string;
  textClassName?: string;
}) {
  return (
    <div className={cn("flex max-w-[85%] flex-col gap-1.5 rounded-2xl rounded-tr-md px-4 py-2.5 ring-1", bubbleClass)}>
      {children}
      {text && <MessageBody text={text} className={textClassName} />}
    </div>
  );
}

export function AnswerTyping() {
  return (
    <span role="status" aria-label="답변 생성 중" className="inline-flex gap-1 py-1 motion-reduce:[&>*]:animate-none">
      <span className="size-1.5 animate-bounce rounded-full bg-muted-foreground [animation-delay:-0.3s]" />
      <span className="size-1.5 animate-bounce rounded-full bg-muted-foreground [animation-delay:-0.15s]" />
      <span className="size-1.5 animate-bounce rounded-full bg-muted-foreground" />
    </span>
  );
}
