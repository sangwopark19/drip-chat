"use client";

import { Fragment, useId, type ComponentType, type ReactNode } from "react";
import { AvatarImg } from "@/components/common/avatar-img";
import { FaceImg } from "@/components/common/face-img";
import { bubbleInlines, groupSegments, inlineText, type ChatSegment, type DialogueSegment } from "@/lib/chat-segments";
import { splitStatusLines, statusLineParts } from "@/lib/chat-status-line";
import type { FaceFrame } from "@/lib/face-frame";
import { cn } from "@/lib/utils";
import { Blocks, Inlines } from "./message-body";

/** 말풍선 옆에 보여 줄 인물 (이름과 얼굴 이미지, 원 안에 보일 부분) */
export type SpeakerInfo = { name: string; imageUrl?: string; imageFace?: FaceFrame; player?: boolean };

/**
 * 대사 조각의 화자 이름(화자 표시에 쓴 그대로) → 보여 줄 인물. null이면 주인공으로 그린다.
 * 인물 카드가 있는 작품은 lib/cast-format.ts의 speakerResolver로 만든다 (본인 이름은 null, 카드 인물은 공식 이름·얼굴, 조연은 이름만).
 */
export type ResolveSpeaker = (name: string) => SpeakerInfo | null;

export type ReplyFaceProps = {
  url?: string;
  face?: FaceFrame;
  name: string;
  caption?: string;
  className?: string;
  children?: ReactNode;
};

// WebView에는 검토된 글만 전달된다. 확대·다운로드 등 웹 전용 동작은 웹에서만 주입한다.
function Initial({ name, className, children }: ReplyFaceProps) {
  return children ?? <AvatarImg name={name} className={className} />;
}

/**
 * 본문 속 상태 줄(「📅 D-30 | 📍 장소 | 💛 마음 0%」, lib/chat-status-line.ts)을 지문과 다른 작은 칸으로 보여 준다.
 * 줄마다 칸을 한 줄로 늘어놓고, 넘치면 다음 줄로 접는다. 글자는 본문 그대로다.
 */
export function StatusStrip({ lines, className }: { lines: string[][]; className?: string }) {
  return (
    <div className={cn("flex flex-col gap-1.5", className)}>
      {lines.map((parts, i) => (
        <ul key={i} className="flex flex-wrap gap-1.5">
          {parts.map((part, j) => (
            <li
              key={j}
              className="rounded-md bg-muted/70 px-2 py-0.5 text-xs leading-5 font-medium text-foreground/80 tabular-nums ring-1 ring-border/60"
            >
              {part}
            </li>
          ))}
        </ul>
      ))}
    </div>
  );
}

/** 따옴표 없는 대사 줄(채팅식 답변의 표시 없는 글)이 통째로 상태 줄이면 그 칸들, 아니면 null */
function statusOnlyLine(line: DialogueSegment): string[][] | null {
  if (line.quoted || !inlineText(line.children).trim()) return null;
  const pieces = splitStatusLines(line.children);
  return pieces.every((p) => p.type === "status") ? pieces.flatMap((p) => p.lines) : null;
}

/**
 * 채팅 모드 답변. 같은 화자의 연속 대사는 한 묶음으로, 지문은 전체 폭에,
 * 표·코드·인용·제목·목록·이미지는 마크다운 그대로 읽는 순서대로 그린다. 조각은 segmentReply가 만든다.
 * 지문 사이의 상태 줄은 지문과 구분되는 작은 칸(StatusStrip)으로 그린다.
 */
export function ReplyContent({
  faceComponent: Face = Initial,
  segments,
  character,
  resolveSpeaker,
  textClassName,
  bubbleClassName,
  nameClassName = "text-sm font-semibold",
  source = "assistant",
  avatarClassName = "mt-0.5 size-9",
  slot,
}: {
  faceComponent?: ComponentType<ReplyFaceProps>;
  segments: ChatSegment[];
  source?: "assistant" | "situation" | "opening";
  /** 주인공 이름과 이 답변의 얼굴 (감정 이미지, 없으면 대표 이미지) */
  character: SpeakerInfo & { imageCaption?: string };
  resolveSpeaker?: ResolveSpeaker;
  /** 글자 크기 (지문·대사·블록에 적용, 이름에는 적용하지 않는다) */
  textClassName?: string;
  /** 말풍선 색·안쪽 여백 */
  bubbleClassName?: string;
  nameClassName?: string;
  avatarClassName?: string;
  /** slot 조각 자리에 넣을 요소 (본문 사이 장면 이미지) */
  slot?: ReactNode;
}) {
  const id = useId();
  // 별도 말풍선을 지정한 소형 미리보기 이외에는 지문과 대사를 같은 본문 폭에서 읽는다.
  const reading = !bubbleClassName;
  const who = (speaker?: string) => (speaker && resolveSpeaker?.(speaker)) || null;
  // 같은 인물이 이어서 말하면 얼굴·이름을 한 번만 보여 준다 (별명으로 불러도 같은 인물이면 한 묶음).
  const runs = groupSegments(segments, (speaker) => {
    const other = who(speaker);
    if (other?.player) return "player";
    if (!speaker && source !== "opening") return "unknown";
    return "speaker:" + (other?.name ?? character.name);
  });
  return (
    <div className={cn("flex min-w-0 flex-col break-words", reading && source !== "opening" ? "gap-3.5" : "gap-2.5")}>
      {runs.map((run, i) => {
        switch (run.type) {
          case "narration":
            return (
              <Fragment key={i}>
                {splitStatusLines(run.children).map((piece, j) =>
                  piece.type === "status" ? (
                    <StatusStrip key={j} lines={piece.lines} className="px-1" />
                  ) : (
                    <p key={j} data-prose="narration" className={cn("whitespace-pre-wrap", reading ? "[&_span]:not-italic [&_span]:text-inherit" : "px-1 italic text-muted-foreground", textClassName)}>
                      <Inlines nodes={piece.children} />
                    </p>
                  ),
                )}
              </Fragment>
            );
          case "block":
            if (reading && source === "opening" && run.block.type === "code") {
              const heading = run.block.text.split("\n")[0];
              if (statusLineParts(heading)) {
                return (
                  <details key={i}>
                    <summary className="cursor-pointer py-1.5 text-sm text-muted-foreground hover:text-primary">
                      상태창　{heading}
                    </summary>
                    <Blocks blocks={[run.block]} />
                  </details>
                );
              }
            }
            return (
              <div key={i} className={cn("flex flex-col gap-3 text-foreground/90", textClassName)}>
                <Blocks blocks={[run.block]} />
              </div>
            );
          case "image":
            return (
              <div key={i}>
                <Inlines nodes={[run.image]} />
              </div>
            );
          case "slot":
            return <div key={i}>{slot}</div>;
          case "dialogue": {
            const other = who(run.speaker);
            const unknown = !run.speaker && source !== "opening";
            const neutral = unknown || other?.player;
            const name = unknown ? "화자 미상" : other?.player && source === "assistant" ? "이용자 역 · AI 작성" : other?.name ?? character.name;
            const url = other ? other.imageUrl : character.imageUrl;
            const face = other ? other.imageFace : character.imageFace;
            if (reading) {
              const speaker = <span id={`${id}-${i}`} className={cn("text-sm font-semibold", neutral ? "text-muted-foreground" : "text-primary", unknown && "sr-only")}>{name}</span>;
              return (
                <div key={i} role="group" aria-labelledby={`${id}-${i}`} className={cn("flex min-w-0 flex-col items-start gap-1 border-l-2 pl-[15px]", !neutral && "border-primary")}>
                  {neutral ? speaker : (
                    // 다인물 작품에서 누가 말하는지 얼굴로도 알아보게 이름 앞에 작은 얼굴을 둔다. 그림이 없으면 이름 첫 글자 원.
                    // 원 안은 그림의 얼굴 위치(face)대로 보이고, 얼굴이나 이름을 누르면 그림을 크게 본다.
                    <Face url={url} face={face} name={name} caption={other ? name : character.imageCaption}>
                      <span className="group/face inline-flex min-h-7 items-center gap-2">
                        <FaceImg src={url} face={face} name={name} className="size-7 text-[11px]" />
                        <span className={cn(url && "group-hover/face:underline")}>{speaker}</span>
                      </span>
                    </Face>
                  )}
                  {run.lines.map((line, j) => {
                    const status = statusOnlyLine(line);
                    return status ? <StatusStrip key={j} lines={status} /> : (
                      <p key={j} data-prose="speech" className={cn("max-w-full whitespace-pre-wrap font-semibold", textClassName)}>
                        <Inlines nodes={line.children} />
                      </p>
                    );
                  })}
                </div>
              );
            }
            return (
              <div key={i} role="group" aria-labelledby={`${id}-${i}`} className="relative flex gap-3">
                {!neutral && <Face url={url} face={face} name={name} caption={other ? name : character.imageCaption} className={avatarClassName} />}
                <div className="flex min-w-0 flex-1 flex-col items-start gap-1">
                  <span id={`${id}-${i}`} className={cn(nameClassName, neutral && "text-xs text-muted-foreground", unknown && "sr-only")}>
                    {name}
                  </span>
                  {run.lines.map((line, j) => {
                    const status = statusOnlyLine(line);
                    if (status) return <StatusStrip key={j} lines={status} className="py-0.5" />;
                    return (
                      <div
                        key={j}
                        className={cn(
                          "max-w-full whitespace-pre-wrap rounded-2xl text-foreground",
                          j === 0 && "rounded-tl-md",
                          unknown ? "px-1 py-0.5" : neutral ? "rounded-none border-l-2 border-border px-3 py-1 text-foreground/85" : bubbleClassName,
                          textClassName,
                        )}
                      >
                        <Inlines nodes={unknown ? line.children : bubbleInlines(line)} />
                      </div>
                    );
                  })}
                </div>
              </div>
            );
          }
        }
      })}
    </div>
  );
}
