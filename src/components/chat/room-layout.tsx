"use client";

import type { ReactNode, Ref } from "react";
import { FaceImg } from "@/components/common/face-img";
import { BUBBLE_COLORS } from "@/lib/config";
import type { FaceFrame } from "@/lib/face-frame";
import { cn } from "@/lib/utils";
import { MessageBody } from "./message-body";
import type { TextSize } from "./settings-store";

// 채팅 화면의 레이아웃은 두 환경이 함께 쓴다. 이동과 구매 등의 동작은 호출하는 쪽에서만 넣는다.
export function RoomHeader({ children, sticky = false }: { children: ReactNode; sticky?: boolean }) {
  return (
    <header className={cn("shrink-0 border-b border-border/70", sticky && "sticky top-0 z-10 bg-background")}>
      <div className="mx-auto flex h-[57px] w-full max-w-[978px] items-center gap-1 px-2 sm:h-[65px] sm:gap-2 sm:px-3.5">
        {children}
      </div>
    </header>
  );
}

export function RoomTitle({ id, name, avatar, face, badge, subtitle }: {
  id?: string;
  name: string;
  avatar?: string;
  face?: FaceFrame;
  badge?: ReactNode;
  subtitle?: string;
}) {
  return (
    <>
      <FaceImg src={avatar} face={face} name={name} className="size-[34px] sm:size-[39px]" />
      <div id={id} className="min-w-0">
        <p className="flex items-center gap-1.5 text-[17px] font-bold leading-tight tracking-tight">
          <span className="truncate">{name}</span>{" "}{badge}
        </p>{" "}
        {subtitle !== undefined && <p className="mt-0.5 truncate text-[13px] leading-tight text-muted-foreground">{subtitle}</p>}
      </div>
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

export function ReadingColumn({ ref, children }: { ref?: Ref<HTMLDivElement>; children: ReactNode }) {
  return (
    <div ref={ref} className="mx-auto flex w-[calc(100%_-_36px)] max-w-[700px] flex-col gap-3 pt-3 pb-[18px] sm:pt-[19px] sm:pb-8">
      {children}
    </div>
  );
}

export function RoomOpening({ title, branched, hasMessages, situation, guide, children }: {
  title?: string;
  branched?: boolean;
  hasMessages: boolean;
  situation?: ReactNode;
  guide?: string;
  children?: ReactNode;
}) {
  return (
    <>
      <div className="space-y-1">
        <p className="text-xs leading-5 text-muted-foreground">캐릭터의 답변은 AI가 생성한 창작물이며 사실이 아닐 수 있어요.</p>
        {branched && hasMessages && <p className="text-xs text-muted-foreground">다른 대화방에서 분기한 대화예요.</p>}
        {(situation || guide) && (
          <details open={!children && !hasMessages}>
            <summary className="cursor-pointer py-2 font-serif font-semibold hover:text-primary">
              {title || "첫 장면"} <span className="ml-1.5 font-sans text-[13px] font-normal text-muted-foreground">장면과 가이드</span>
            </summary>
            {situation}
            {guide && <p className="whitespace-pre-wrap rounded-lg bg-muted p-3 text-sm leading-relaxed">{guide}</p>}
          </details>
        )}
      </div>
      {children}
    </>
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
