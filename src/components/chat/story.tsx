"use client";

import { Fragment, useEffect, useId, useLayoutEffect, useRef, useState, type ComponentType, type KeyboardEvent, type ReactNode, type Ref } from "react";
import { ArrowUp, Send } from "lucide-react";
import { FaceImg } from "@/components/common/face-img";
import type { ChatSegment } from "@/lib/chat-segments";
import { firstParagraph, storyPieces } from "@/lib/chat-story";
import { statusLineParts } from "@/lib/chat-status-line";
import type { FaceFrame } from "@/lib/face-frame";
import { cn } from "@/lib/utils";
import { Blocks, Inlines, MessageBody } from "./message-body";
import { StatusStrip, type ReplyFaceProps, type ResolveSpeaker, type SpeakerInfo } from "./reply-content";
import { AnswerTyping } from "./room-layout";

/*
 * 대화 화면 부품. 작품 상세의 첫 장면, 체험방, 광고 착지가 함께 쓴다.
 * 줄글과 말풍선을 가르는 규칙은 lib/chat-story.ts에 있다. 여기는 그 조각을 그리기만 한다.
 *
 *   StoryScene     접었다 펼치는 상황 지문
 *   StoryReply     인물의 답변·첫 대사 (이름표 + 말풍선, 긴 서술은 줄글)
 *   StoryMine      내가 보낸 말
 *   StoryWaiting   답변을 기다리는 동안의 이름표와 입력 중 표시
 *   StoryReplies   추천 답장 목록
 *   StoryComposer  입력창과 전송 버튼
 */

/** 이야기 글(지문·대사)의 글꼴과 크기 */
export const STORY_TEXT = "font-serif text-story";
/** 인라인 지문 표시(기울임·흐림)를 끄고 놓인 자리의 색을 따른다 */
const PLAIN = "[&_span]:not-italic [&_span]:text-inherit [&_span]:font-[inherit]";
const BUBBLE = "w-fit max-w-full rounded-[4px_18px_18px_18px] border bg-card px-3.5 py-3";
/** 13px 글자 버튼. 보이는 줄 높이는 그대로 두고 누름 자리는 44px이다 */
export const STORY_LINK = "inline-flex min-h-11 min-w-11 items-center text-sub font-bold text-primary hover:underline underline-offset-4";

function PlainFace({ children }: ReplyFaceProps) {
  return children;
}

/** 말풍선 위의 얼굴과 이름. quiet는 이름만 흐리게 (이용자 역할로 AI가 쓴 대사) */
function SpeakerTag({ id, name, url, face, quiet }: { id?: string; name: string; url?: string; face?: FaceFrame; quiet?: boolean }) {
  return (
    <span className="inline-flex min-h-7 max-w-full items-center gap-2">
      {!quiet && <FaceImg src={url} face={face} name={name} className="size-7 text-xs" />}
      <span id={id} className={cn("min-w-0 truncate text-sub font-bold", quiet ? "text-muted-foreground" : "text-primary")}>{name}</span>
    </span>
  );
}

/**
 * 인물의 답변 하나 또는 첫 대사. segments는 lib/chat-segments.ts의 segmentReply가 만든다.
 * brief는 첫 말풍선 하나만 그린다. "tight"는 그 안의 몸짓도 두 줄로 줄인다(높이가 모자란 체험방 첫 화면). faceComponent를 넘기면 이름표를 눌러 얼굴을 크게 볼 수 있다.
 */
export function StoryReply({ segments, character, resolveSpeaker, source = "assistant", brief, faceComponent: Face = PlainFace, slot, className }: {
  segments: readonly ChatSegment[];
  /** 화자를 밝히지 않은 대사를 맡는 인물과 얼굴 */
  character: SpeakerInfo & { imageCaption?: string };
  resolveSpeaker?: ResolveSpeaker;
  source?: "assistant" | "situation" | "opening";
  brief?: boolean | "tight";
  faceComponent?: ComponentType<ReplyFaceProps>;
  /** 본문 사이 장면 이미지 자리 */
  slot?: ReactNode;
  className?: string;
}) {
  const id = useId();
  const who = (speaker?: string) => (speaker && resolveSpeaker?.(speaker)) || null;
  // AI 답변은 대사마다 밝힌 화자만 믿는다. 밝히지 않은 대사를 주인공의 말로 단정하지 않는다.
  const unknown = (speaker?: string) => !speaker && source !== "opening";
  const all = storyPieces(segments, speaker => {
    const other = who(speaker);
    return other?.player ? "player" : unknown(speaker) ? "unknown" : "speaker:" + (other?.name ?? character.name);
  });
  const pieces = brief ? [all.find(p => p.type === "bubble") ?? all[0]].filter(Boolean) : all;
  return (
    <div className={cn("flex min-w-0 flex-col gap-3.5 break-words", STORY_TEXT, className)}>
      {pieces.map((piece, i) => {
        switch (piece.type) {
          case "prose":
            return <p key={i} data-prose="narration" className={cn("whitespace-pre-wrap text-muted-foreground", PLAIN)}><Inlines nodes={piece.children} /></p>;
          case "status":
            return <StatusStrip key={i} lines={piece.lines} className="font-sans" />;
          case "image":
            return <div key={i}><Inlines nodes={[piece.image]} /></div>;
          case "slot":
            return <Fragment key={i}>{slot}</Fragment>;
          case "block": {
            const heading = piece.block.type === "code" ? piece.block.text.split("\n")[0] : "";
            if (source === "opening" && statusLineParts(heading)) {
              return (
                <details key={i} className="font-sans">
                  <summary className="min-h-11 cursor-pointer py-3 text-sub text-muted-foreground hover:text-foreground">상태창　{heading}</summary>
                  <Blocks blocks={[piece.block]} />
                </details>
              );
            }
            return <div key={i} className="flex flex-col gap-3 text-foreground/90"><Blocks blocks={[piece.block]} /></div>;
          }
          case "bubble": {
            const other = who(piece.speaker);
            const anonymous = unknown(piece.speaker);
            const name = anonymous ? "화자 미상" : other?.player && source === "assistant" ? "이용자 역 · AI 작성" : other?.name ?? character.name;
            const url = other ? other.imageUrl : character.imageUrl;
            const face = other ? other.imageFace : character.imageFace;
            const quiet = Boolean(other?.player);
            return (
              <div key={i} role="group" aria-labelledby={`${id}-${i}`} className="flex min-w-0 flex-col items-start gap-1.5">
                {anonymous ? <span id={`${id}-${i}`} className="sr-only">{name}</span>
                  : quiet ? <SpeakerTag id={`${id}-${i}`} name={name} quiet />
                    : <Face url={url} face={face} name={name} caption={other ? name : character.imageCaption}>
                        <SpeakerTag id={`${id}-${i}`} name={name} url={url} face={face} />
                      </Face>}
                <div className={cn(BUBBLE, "flex flex-col gap-1.5")}>
                  {piece.parts.map((part, j) => (
                    <p key={j} data-prose={part.type === "line" ? "speech" : "narration"}
                      className={cn("whitespace-pre-wrap", PLAIN, part.type === "line" ? "font-semibold" : "text-muted-foreground",
                        // 몸짓이 길어도 대사가 바로 보이게 두 줄로 줄인다. 전체는 '장면 읽기'에서 읽는다.
                        brief === "tight" && part.type === "beat" && "max-lg:line-clamp-2 max-lg:[@container(height<220px)]:line-clamp-1")}>
                      <Inlines nodes={part.children} />
                    </p>
                  ))}
                </div>
              </div>
            );
          }
        }
      })}
    </div>
  );
}

const CLAMP = { 4: "line-clamp-4", 6: "line-clamp-6" } as const;

/** 상황 지문. 접으면 첫 문단만 정한 줄 수까지 보이고, 펼치면 전체를 읽는다. onToggle을 주면 여닫는 상태를 바깥에서 갖는다 */
export function StoryScene({ segments, character, resolveSpeaker, lines = 4, label = "더 읽기", more: outside, open: given, onToggle, className }: {
  segments: readonly ChatSegment[];
  character: SpeakerInfo;
  resolveSpeaker?: ResolveSpeaker;
  lines?: keyof typeof CLAMP;
  label?: string;
  /** 지문 말고도 함께 펼칠 것이 있는지 */
  more?: boolean;
  open?: boolean;
  onToggle?: () => void;
  className?: string;
}) {
  const id = useId();
  const [own, setOwn] = useState(false);
  const open = given ?? own;
  const { text, more } = firstParagraph(segments);
  // 화면 폭에 따라 줄 수가 달라 실제로 잘렸는지 잰다. 재기 전에는 글자 수로 어림한다.
  const [clipped, setClipped] = useState(text.length > lines * 28);
  const ref = useRef<HTMLParagraphElement>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const measure = () => setClipped(el.scrollHeight - el.clientHeight > 4);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, [text, open]);
  if (!segments.length) return null;
  return (
    <div className={cn("min-w-0", className)}>
      <div id={id}>
        {open || !text ? <StoryReply source="situation" segments={segments} character={character} resolveSpeaker={resolveSpeaker} />
          : <p ref={ref} className={cn(STORY_TEXT, "whitespace-pre-line break-words text-muted-foreground", CLAMP[lines])}>{text}</p>}
      </div>
      {!!text && (open || more || clipped || outside) && (
        <button type="button" aria-expanded={open} aria-controls={id} onClick={onToggle ?? (() => setOwn(!open))} className={STORY_LINK}>{open ? "접기" : label}</button>
      )}
    </div>
  );
}

/** 내가 보낸 말. plain이 아니면 *지문*을 옅게 구분한다 */
export function StoryMine({ text, plain }: { text: string; plain?: boolean }) {
  return (
    <div className="ml-auto w-fit max-w-[86%] rounded-[18px_18px_4px_18px] bg-primary px-3.5 py-2.5 text-body leading-relaxed break-words whitespace-pre-wrap text-primary-foreground">
      {plain ? text : <MessageBody text={text} className={cn("gap-2 text-inherit [&_.italic]:opacity-85", PLAIN)} />}
    </div>
  );
}

/** 답변을 기다리는 동안. 8초가 지나면 다시 보내지 않게 알린다. busy는 화면을 못 보는 사람에게 읽어 줄 말이다 */
export function StoryWaiting({ character, busy }: { character: SpeakerInfo; busy: string }) {
  const [late, setLate] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setLate(true), 8000);
    return () => clearTimeout(timer);
  }, []);
  return (
    <div className="flex flex-col items-start gap-1.5">
      <SpeakerTag name={character.name} url={character.imageUrl} face={character.imageFace} />
      <div className={cn(BUBBLE, "flex items-center py-3.5")}><AnswerTyping /></div>
      <p role="status" className={cn("text-sub text-muted-foreground", !late && "sr-only")}>
        {late ? "답장이 조금 늦어지고 있어요. 다시 보내지 않아도 돼요." : busy}
      </p>
    </div>
  );
}

/** 추천 답장 하나. index는 시작 설정의 추천 답장(replySuggestions) 원래 번호다 */
export type StoryChoice = { index: number; text: string };

/**
 * 추천 답장 목록. onPick을 주면 누르는 즉시 부르고, submit이면 감싼 폼을 제출한다(누른 번호는 submitter의 data-reply로 읽는다).
 * short는 광고 첫 화면의 짧은 답장 두 개를 나란히 둔다. 답장 글이 방문 분석에 남지 않게 aria-label은 고정 문구다.
 */
export function StoryReplies({ items, disabled, onPick, submit, short, ref, className }: {
  items: readonly StoryChoice[];
  disabled?: boolean;
  onPick?: (choice: StoryChoice) => void;
  submit?: boolean;
  short?: boolean;
  ref?: Ref<HTMLUListElement>;
  className?: string;
}) {
  const id = useId();
  return (
    <ul ref={ref} aria-label="추천 답장" className={cn(short ? "grid grid-cols-2 gap-2" : "flex flex-col gap-1.5", className)}>
      {items.map((item, i) => (
        <li key={item.index} className="flex min-w-0">
          <button type={submit ? "submit" : "button"} data-reply={item.index} disabled={disabled} onClick={onPick && (() => onPick(item))}
            aria-label={`추천 답장 ${i + 1}`} aria-labelledby={`${id}-${i}`}
            className={cn("w-full rounded-[14px] border transition-colors disabled:opacity-60",
              short ? "flex min-h-12 items-center justify-center gap-1.5 px-2 py-2 text-body font-semibold break-keep" : "min-h-11 px-3.5 py-2 text-left text-sm leading-normal",
              short && i === 0 ? "border-transparent bg-primary text-primary-foreground hover:bg-primary/90" : "bg-card hover:border-primary/60 hover:bg-muted")}>
            <span id={`${id}-${i}`} className="min-w-0 break-words">
              {short ? item.text : <MessageBody text={item.text} className="gap-1 text-foreground [&_span]:font-normal [&_span]:not-italic" />}
            </span>
            {short && <Send aria-hidden className="size-3.5 shrink-0" />}
          </button>
        </li>
      ))}
    </ul>
  );
}

/** 입력창 한 줄. 입력한 만큼 네 줄까지 늘어난다. Enter로 보내고 Shift+Enter로 줄을 바꾼다. 한글 조합 중에는 보내지 않는다 */
export function StoryComposer({ value, onChange, onSend, sending, placeholder = "답장 쓰기", maxLength, inputRef, className }: {
  value: string;
  onChange: (value: string) => void;
  onSend: () => void;
  sending?: boolean;
  placeholder?: string;
  maxLength?: number;
  inputRef?: Ref<HTMLTextAreaElement>;
  className?: string;
}) {
  function onKeyDown(e: KeyboardEvent<HTMLTextAreaElement>) {
    if (e.key !== "Enter" || e.shiftKey || e.nativeEvent.isComposing || e.keyCode === 229) return;
    e.preventDefault();
    onSend();
  }
  return (
    <form className={cn("flex items-end gap-2", className)} onSubmit={e => { e.preventDefault(); onSend(); }}>
      <textarea ref={inputRef} aria-label="메시지" rows={1} maxLength={maxLength} placeholder={placeholder} readOnly={sending}
        value={value} onChange={e => onChange(e.target.value)} onKeyDown={onKeyDown}
        className="scrollbar-none max-h-28 min-h-12 min-w-0 flex-1 resize-none rounded-3xl border border-input bg-card px-4 py-[0.6875rem] text-base leading-6 [field-sizing:content] placeholder:text-subtle" />
      <button type="submit" aria-label="전송" disabled={sending || !value.trim()}
        className="grid size-12 shrink-0 place-items-center rounded-full bg-primary text-primary-foreground hover:bg-primary/90 disabled:bg-muted disabled:text-subtle">
        <ArrowUp aria-hidden className="size-5" />
      </button>
    </form>
  );
}
