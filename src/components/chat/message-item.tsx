"use client";

import { memo, useId, useState } from "react";
import {
  Camera,
  ChevronLeft,
  ChevronRight,
  Compass,
  Copy,
  Cpu,
  Flag,
  GitBranch,
  ImagePlus,
  Loader2,
  MapPin,
  MoreHorizontal,
  Pause,
  Pencil,
  RefreshCw,
  ThumbsDown,
  ThumbsUp,
  Trash2,
  Undo2,
  Volume2,
} from "lucide-react";
import { toast } from "sonner";
import { AiImageLabel } from "@/components/common/ai-image-notice";
import { FaceImg } from "@/components/common/face-img";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Textarea } from "@/components/ui/textarea";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import type { CharacterImage, MessageAttachment } from "@/db/schema";
import { ownImages } from "@/lib/cast-assets";
import { dropPartialSpeakerMarker, hasSpeakerMarker, speakerMarkersToNames, stripSpeakerMarkers, type SpeakerRoster } from "@/lib/cast-format";
import { displayCommands, parseCommand, type CommandRef, type PublicCommand } from "@/lib/chat-commands";
import { emotionFace, findEmotionImage, parseAssistantText, statusLineOf } from "@/lib/chat-format";
import { shownAssetIds, type BodyImages } from "@/lib/chat-markdown";
import { segmentReply } from "@/lib/chat-segments";
import type { ReplyReceipt } from "@/lib/chat/generation-types";
import { POINT_NAME } from "@/lib/config";
import type { FaceFrame } from "@/lib/face-frame";
import { cn } from "@/lib/utils";
import { CommandChip } from "./command-palette";
import { layoutIndex, selectedLayout, type ReplyLayout, type ReplyLayouts } from "@/lib/reply-layout";
import { CommandDocument } from "./command-document";
import { MessageBody } from "./message-body";
import { Face, ReplySegments, type ResolveSpeaker } from "./reply-segments";

export { findEmotionImage };

export type RegenerateMode = "again" | "direction" | "model";

/** 메시지 조작 콜백 (ChatView가 한 번 만들어 모든 메시지에 넘긴다) */
export type MessageActions = {
  regenerate: (mode: RegenerateMode) => void;
  edit: (id: string, text: string) => Promise<void>;
  deleteFrom: (id: string) => void;
  deleteOne: (id: string) => void;
  branch: (id: string) => void;
  selectVariant: (id: string, index: number) => void;
  rate: (id: string, rating: "like" | "dislike") => void;
  report: (id: string) => void;
  listen: (id: string, text: string) => void;
  sceneImage: (id: string) => void;
  openImage: (id: string, attachment: MessageAttachment) => void;
};

type Props = {
  id: string;
  role: "user" | "assistant";
  text: string;
  characterName: string;
  userName: string;
  avatarUrl?: string;
  /** 대표 이미지의 대화방 얼굴 위치 (lib/face-frame.ts) */
  avatarFace?: FaceFrame;
  images: CharacterImage[];
  /** 답변 본문 이미지 (img:코드·허용된 ![](주소), 멀티 이미지 설정 반영) */
  bodyImages: BodyImages;
  textSizeClass: string;
  /** 내 말풍선 색 클래스 (BUBBLE_COLORS) */
  bubbleClass: string;
  storyMode: boolean;
  /** 이 작품이 고정 상태창을 켰는가. 켰을 때만 답변 끝의 상태창 태그(<hud …/>)를 본문에서 뺀다 */
  statusWindow: boolean;
  /** 모델이 그대로 쓴 {{user}}·{{char}}를 화면에서 바꿀 이름 */
  names?: { user: string; char: string };
  streaming: boolean;
  busy: boolean;
  isLast: boolean;
  variants: string[];
  layouts?: ReplyLayouts;
  pendingLayout?: ReplyLayout;
  readOnly: boolean;
  imagesEnabled: boolean;
  canSceneImage: boolean;
  attachments: MessageAttachment[];
  rating?: "like" | "dislike";
  imageLoading: boolean;
  audio: "idle" | "loading" | "playing";
  actions: MessageActions;
  /** 이 화면이 방금 받은 답변의 실제 차감 내역 (지금 보이는 답변일 때만) */
  receipt?: ReplyReceipt;
  /** 이 작품 단축어 (지난 메시지에 쓰인 바뀐·지운 단축어 포함). 사용자 메시지의 명령을 칩으로 보여 준다 */
  commands?: readonly PublicCommand[];
  /** 사용자 메시지에 남은 단축어 기록 (저장된 메시지는 기록이 있을 때만 제작자 단축어 칩을 만든다, MessageExtras.command) */
  recordedCommand?: CommandRef | null;
  /** 채팅 모드 대사 조각의 화자 이름 → 인물 (인물 카드). 없으면 모든 대사를 이 캐릭터로 그린다 */
  resolveSpeaker?: ResolveSpeaker;
  /** 화자 표시를 읽을 명단(speakerRoster(cast, 캐릭터 이름)). resolveSpeaker와 함께 넘긴다 */
  speakerRoster?: SpeakerRoster;
};

/** 답변 아래 차감 내역: 본문 글자 수·토큰 수와 이번 답변으로 실제 차감된 드립 */
function ReceiptBadge({ receipt }: { receipt: ReplyReceipt }) {
  const badgeId = useId();
  const charged = receipt.base + receipt.output + receipt.thinking - receipt.refunded;
  const over = Math.max(0, receipt.outputTokens - receipt.baseTokens);
  const rows: { label: string; value: string }[] = [
    { label: "본문 (상태 태그 제외, 공백 포함)", value: `${receipt.chars.toLocaleString()}자` },
    { label: `출력${receipt.estimated ? " (추정)" : ""}`, value: `${receipt.outputTokens.toLocaleString()} 토큰` },
    ...(receipt.reasoningTokens > 0 ? [{ label: "생각", value: `${receipt.reasoningTokens.toLocaleString()} 토큰` }] : []),
    { label: `기본${receipt.freeReply ? " (출석 무료 답변)" : ""}`, value: `${receipt.base.toLocaleString()}${POINT_NAME}` },
    ...(receipt.output > 0
      ? [{ label: `출력량 (기본 ${receipt.baseTokens.toLocaleString()} 토큰보다 ${over.toLocaleString()} 많음)`, value: `+${receipt.output.toLocaleString()}${POINT_NAME}` }]
      : []),
    ...(receipt.thinking > 0 ? [{ label: "생각", value: `+${receipt.thinking.toLocaleString()}${POINT_NAME}` }] : []),
    ...(receipt.refunded > 0 ? [{ label: "끊긴 답변 환불", value: `−${receipt.refunded.toLocaleString()}${POINT_NAME}` }] : []),
  ];
  return (
    <Popover>
      <PopoverTrigger asChild>
        <button type="button" id={badgeId} aria-label="이번 답변 차감 내역" aria-labelledby={`${badgeId}-value ${badgeId}`} className="ml-1 shrink-0 rounded px-1 text-[13px] text-muted-foreground tabular-nums">
          <span id={`${badgeId}-value`}>{receipt.chars.toLocaleString()}자 · {receipt.freeReply && charged === 0 ? "무료" : `${charged.toLocaleString()}${POINT_NAME}`}</span>
        </button>
      </PopoverTrigger>
      <PopoverContent className="flex max-w-72 flex-col gap-2 text-[13px]">
        <p className="font-semibold">이번 답변 차감</p>
        {rows.map((r, i) => (
          <p key={i} className="flex justify-between gap-4">
            <span>{r.label}</span>
            <span className="shrink-0 tabular-nums">{r.value}</span>
          </p>
        ))}
        {receipt.freeReply === "returned" && <p className="opacity-80">짧게 끊긴 답변이라 오늘 무료 답변 횟수를 돌려드렸어요.</p>}
        {receipt.truncated && receipt.refunded === 0 && receipt.freeReply !== "returned" && <p className="opacity-80">중간에 끊긴 답변이라 출력·생각 추가 차감은 받지 않았어요.</p>}
        {receipt.estimated && !receipt.truncated && <p className="opacity-80">멈춘 답변은 모델 사용량을 받지 못해 출력 토큰을 본문 글자 수로 추정했어요.</p>}
      </PopoverContent>
    </Popover>
  );
}

function IconAction({
  label,
  onClick,
  disabled,
  active,
  children,
}: {
  label: string;
  onClick: () => void;
  disabled?: boolean;
  active?: boolean;
  children: React.ReactNode;
}) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button
          variant="ghost"
          size="icon"
          className={cn("size-7 text-muted-foreground", active && "text-primary")}
          disabled={disabled}
          onClick={onClick}
          aria-label={label}
          aria-pressed={active}
        >
          {children}
        </Button>
      </TooltipTrigger>
      <TooltipContent>{label}</TooltipContent>
    </Tooltip>
  );
}

function MessageItemInner(props: Props) {
  const { id, role, text, streaming, busy, isLast, variants, readOnly, actions } = props;
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState("");

  const layout = props.pendingLayout ?? selectedLayout(props.layouts);
  const isDocument = role === "assistant" && layout.format !== "chat";
  const parsed = role === "assistant" ? parseAssistantText(text, { statusWindow: props.statusWindow, names: props.names }) : { meta: {}, body: text };
  // 대사 앞 화자 표시(@이름@)를 읽어 말풍선마다 화자를 붙이고, 말풍선 밖으로 나가는 글에는 표시를 남기지 않는다.
  // speakers: 화자 표시를 읽을 명단 (사용자 메시지는 null)
  const speakers = role === "assistant" && !isDocument && props.resolveSpeaker ? (props.speakerRoster ?? []) : null;
  // 캐릭터 본인의 얼굴·감정 이미지는 인물 카드에 분류한 이미지를 빼고 찾는다 (본인 대사 옆에 다른 인물 얼굴이 뜨지 않게).
  const own = ownImages(props.images);
  const emotionMatch = role === "assistant" && props.imagesEnabled ? findEmotionImage(own, parsed.meta.emotion) : undefined;
  // 소설 모드의 큰 감정 이미지. 같은 에셋을 본문에서 보여 주면 생략한다 (한 답변에 같은 그림 두 번 방지).
  // 채팅 모드는 큰 이미지 대신 얼굴(아바타)이 감정을 따라 바뀐다.
  const emotionImage =
    props.storyMode && emotionMatch && !shownAssetIds(parsed.body, props.bodyImages).includes(emotionMatch.id) ? emotionMatch : undefined;
  // 채팅 모드 얼굴: 감정 이미지(채팅 이미지를 켰을 때), 없으면 대표 이미지. 채팅 테스트와 같은 규칙(emotionFace).
  const face = role === "assistant" && props.imagesEnabled ? emotionFace(own, parsed.meta.emotion) : undefined;
  const faceUrl = face?.url ?? props.avatarUrl;
  const faceFrame = face ? face.face : props.avatarFace;
  const faceCaption = face?.emotion.trim() || props.characterName;
  const variantIndex = layoutIndex(props.layouts, variants, text);
  const attachment = props.imagesEnabled ? props.attachments[0] : undefined;

  const startEdit = () => {
    setDraft(role === "assistant" ? parsed.body : text);
    setEditing(true);
  };
  const saveEdit = async () => {
    // 본문 사이 이미지 자리는 고친 글에서 빠지고, 그 답변의 장면 이미지는 본문 아래에 남는다.
    const statusLine = role === "assistant" ? statusLineOf(text) : "";
    await actions.edit(id, `${statusLine}${draft.trim()}`);
    setEditing(false);
  };
  // 복사는 화자 표시를 `이름: ` 으로 바꾼다 (붙여 넣은 곳에서도 누가 한 말인지 읽히게, 별명은 공식 이름으로).
  const copyText = speakers
    ? speakerMarkersToNames(parsed.body, (name) => props.resolveSpeaker?.(name)?.name ?? props.characterName, speakers)
    : parsed.body;
  const copy = () => navigator.clipboard.writeText(copyText).then(() => toast.success("복사했어요"));

  const menu = (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="icon" className="size-7 text-muted-foreground" disabled={busy && !readOnly} aria-label="메시지 메뉴">
          <MoreHorizontal className="size-4" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align={role === "user" ? "end" : "start"} className="w-52">
        <DropdownMenuItem onSelect={copy}>
          <Copy /> 복사
        </DropdownMenuItem>
        {!readOnly && (
          <>
            <DropdownMenuItem onSelect={startEdit}>
              <Pencil /> 수정
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={() => actions.branch(id)}>
              <GitBranch /> 여기까지 새 대화방으로 분기
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem onSelect={() => actions.deleteOne(id)}>
              <Trash2 /> 이 메시지만 삭제
            </DropdownMenuItem>
            <DropdownMenuItem variant="destructive" onSelect={() => actions.deleteFrom(id)}>
              <Undo2 /> 여기부터 지우고 되감기
            </DropdownMenuItem>
          </>
        )}
        {role === "assistant" && (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuItem onSelect={() => actions.report(id)}>
              <Flag /> 신고
            </DropdownMenuItem>
          </>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );

  const assistantActions = !streaming && (
    <div className="flex flex-wrap items-center gap-0.5 [&_button]:min-h-9 [&_button]:min-w-9">
      {variants.length > 1 && (
        <div className="mr-1 flex items-center text-xs text-muted-foreground">
          <button
            type="button"
            className="rounded p-1 hover:bg-accent disabled:opacity-30"
            disabled={busy || readOnly || variantIndex <= 0}
            onClick={() => actions.selectVariant(id, variantIndex - 1)}
            aria-label="이전 답변"
          >
            <ChevronLeft className="size-4" />
          </button>
          <span className="tabular-nums">
            {Math.max(variantIndex, 0) + 1}/{variants.length}
          </span>
          <button
            type="button"
            className="rounded p-1 hover:bg-accent disabled:opacity-30"
            disabled={busy || readOnly || variantIndex < 0 || variantIndex >= variants.length - 1}
            onClick={() => actions.selectVariant(id, variantIndex + 1)}
            aria-label="다음 답변"
          >
            <ChevronRight className="size-4" />
          </button>
        </div>
      )}
      {isLast && !readOnly && (
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="ghost" size="icon" className="size-7 text-muted-foreground" disabled={busy} aria-label="다시 생성">
              <RefreshCw className="size-3.5" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start" className="w-52">
            <DropdownMenuItem onSelect={() => actions.regenerate("again")}>
              <RefreshCw /> 그냥 다시 생성
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={() => actions.regenerate("direction")}>
              <Compass /> 원하는 방향으로 다시 생성
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={() => actions.regenerate("model")}>
              <Cpu /> 다른 모델로 다시 생성
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      )}
      {!readOnly && (
        <>
          <IconAction label="좋아요" active={props.rating === "like"} disabled={busy} onClick={() => actions.rate(id, "like")}>
            <ThumbsUp className={cn("size-3.5", props.rating === "like" && "fill-current")} />
          </IconAction>
          <IconAction label="아쉬워요" active={props.rating === "dislike"} disabled={busy} onClick={() => actions.rate(id, "dislike")}>
            <ThumbsDown className={cn("size-3.5", props.rating === "dislike" && "fill-current")} />
          </IconAction>
          {!isDocument && <IconAction
            label={props.audio === "playing" ? "그만 듣기" : "듣기"}
            active={props.audio === "playing"}
            disabled={props.audio === "loading"}
            onClick={() => actions.listen(id, parsed.body)}
          >
            {props.audio === "loading" ? (
              <Loader2 className="size-3.5 animate-spin" />
            ) : props.audio === "playing" ? (
              <Pause className="size-3.5" />
            ) : (
              <Volume2 className="size-3.5" />
            )}
          </IconAction>}
          {props.imagesEnabled && props.canSceneImage && (
            <IconAction
              label={attachment ? "장면 이미지 다시 만들기" : "장면 이미지 만들기"}
              disabled={props.imageLoading}
              onClick={() => actions.sceneImage(id)}
            >
              <ImagePlus className="size-3.5" />
            </IconAction>
          )}
        </>
      )}
      {menu}
      {props.receipt && <ReceiptBadge receipt={props.receipt} />}
    </div>
  );

  const editor = (
    <div className="flex w-full flex-col gap-2">
      <Textarea value={draft} onChange={(e) => setDraft(e.target.value)} className="min-h-32 text-sm" autoFocus />
      {speakers && hasSpeakerMarker(draft, speakers) && (
        // 수정 창은 저장된 원문 그대로다. 표시를 이름표로 바꿔 보여 주면 저장할 때 되돌리다 사용자가 쓴 글을 표시로 잘못 바꿀 수 있다.
        <p className="text-xs leading-relaxed text-muted-foreground">
          @이름@은 말하는 인물 표시예요. 표시가 없으면 이름과 얼굴 없이 보여요.
        </p>
      )}
      <div className="flex justify-end gap-2">
        <Button size="sm" variant="ghost" onClick={() => setEditing(false)}>
          취소
        </Button>
        <Button size="sm" onClick={saveEdit} disabled={!draft.trim()}>
          저장
        </Button>
      </div>
    </div>
  );

  if (role === "user") {
    // 단축어는 명령 대신 칩으로 보여 준다. 수정 창에는 명령째 원문이 들어가 지우면 다시 생성할 때 지시도 빠진다.
    const { command, rest } = parseCommand(text, displayCommands(props.commands ?? [], props.recordedCommand));
    const userBody = command ? rest : text;
    const shortcutChip = command && <CommandChip label={command.label} />;
    return (
      <div className={cn("group flex flex-col gap-1", props.storyMode ? "items-stretch" : "items-end")}>
        {editing ? (
          editor
        ) : props.storyMode ? (
          <div className="flex flex-col gap-1 rounded-xl border-l-2 border-primary/50 bg-muted/40 px-4 py-2.5">
            <p className="text-[11px] font-semibold text-primary">{props.userName}</p>
            {shortcutChip}
            {userBody && <MessageBody text={userBody} className={props.textSizeClass} />}
          </div>
        ) : (
          <div className={cn("flex max-w-[85%] flex-col gap-1.5 rounded-2xl rounded-tr-md px-4 py-2.5 ring-1", props.bubbleClass)}>
            {shortcutChip}
            {userBody && <MessageBody text={userBody} className={props.textSizeClass} />}
          </div>
        )}
        <div className={cn("flex justify-end opacity-100 transition [@media(hover:hover)]:opacity-0 group-hover:opacity-100 group-focus-within:opacity-100", props.storyMode && "justify-start")}>
          {!editing && !streaming && menu}
        </div>
      </div>
    );
  }

  const typing = (
    <span role="status" aria-label="답변 생성 중" className="inline-flex gap-1 py-1 motion-reduce:[&>*]:animate-none">
      <span className="size-1.5 animate-bounce rounded-full bg-muted-foreground [animation-delay:-0.3s]" />
      <span className="size-1.5 animate-bounce rounded-full bg-muted-foreground [animation-delay:-0.15s]" />
      <span className="size-1.5 animate-bounce rounded-full bg-muted-foreground" />
    </span>
  );

  const metaChip = (parsed.meta.date || parsed.meta.location) && (
    <span className="flex items-center gap-1 rounded-full bg-muted px-2 py-0.5 text-[11px] text-muted-foreground">
      <MapPin className="size-3" />
      {[parsed.meta.date, parsed.meta.location].filter(Boolean).join(" · ")}
    </span>
  );

  const sceneImage = (attachment || props.imageLoading) && (
    <div className="w-56 sm:w-64">
      {props.imageLoading ? (
        <div className="flex aspect-[3/4] w-full flex-col items-center justify-center gap-2 rounded-xl bg-muted text-xs text-muted-foreground">
          <Loader2 className="size-5 animate-spin" />
          장면을 그리는 중이에요
        </div>
      ) : attachment ? (
        <>
          <button type="button" onClick={() => actions.openImage(id, attachment)} className="block w-full overflow-hidden rounded-xl ring-1 ring-border">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={attachment.url} alt="AI가 만든 장면 이미지" loading="lazy" className="aspect-[3/4] w-full object-cover" />
          </button>
          <AiImageLabel className="mt-1 flex px-0.5" />
        </>
      ) : null}
    </div>
  );

  // 성인 장면 모드: 대화 모델이 고른 본문 자리(<image scene/>)에 장면 이미지를 끼워 넣는다.
  const inlineSplit = parsed.image && sceneImage ? { at: parsed.image.at, node: sceneImage } : undefined;
  // 말풍선으로 나누지 않는 본문(소설 모드)은 화자 표시를 지운다. 장면 이미지 자리는 지운 글자만큼 앞당긴다.
  const shownAt = inlineSplit && speakers ? stripSpeakerMarkers(parsed.body.slice(0, inlineSplit.at), speakers).length : inlineSplit?.at;
  // 쓰는 중인 표시(@민)도 글자로 깜빡이지 않게 뗀다.
  const unmarked = (t: string) => stripSpeakerMarkers(streaming ? dropPartialSpeakerMarker(t) : t, speakers);
  const shownBody = speakers
    ? inlineSplit
      ? stripSpeakerMarkers(parsed.body.slice(0, inlineSplit.at), speakers) + unmarked(parsed.body.slice(inlineSplit.at))
      : unmarked(parsed.body)
    : parsed.body;
  const renderBody = (className: string) => (
    <MessageBody
      text={shownBody}
      className={className}
      images={props.bodyImages}
      slot={inlineSplit && shownAt !== undefined ? { at: shownAt, node: inlineSplit.node } : undefined}
    />
  );

  // 캐릭터가 사진을 보여 주는 답변(status photo)이면 눌러서 장면 이미지를 만드는 카드를 띄운다. 생성·차감은 누른 뒤에만.
  const photo = parsed.meta.photo;
  const photoCard = photo && props.imagesEnabled && props.canSceneImage && !readOnly && !streaming && !attachment && !props.imageLoading && (
    <button
      type="button"
      onClick={() => actions.sceneImage(id)}
      className="flex w-56 items-center gap-3 rounded-xl border border-dashed border-primary/40 bg-primary/5 px-3 py-2.5 text-left transition hover:bg-primary/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:w-64"
    >
      <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-primary/15 text-primary">
        <Camera className="size-4" />
      </span>
      <span className="flex min-w-0 flex-col">
        <span className="text-sm font-medium">사진 보기</span>
        <span className="line-clamp-2 text-xs text-muted-foreground">{photo}</span>
      </span>
    </button>
  );

  const visibleReply = isLast && !editing && !!parsed.body.trim() ? "" : undefined;
  if (isDocument) {
    return (
      <div data-reader-reply={visibleReply} className="group flex min-w-0 flex-col gap-2">
        {editing ? editor : parsed.body
          ? <CommandDocument layout={layout} text={parsed.body} images={props.bodyImages} className={props.textSizeClass} />
          : typing}
        {sceneImage}
        {photoCard}
        {!editing && assistantActions}
      </div>
    );
  }

  // 채팅 모드는 지문과 대사를 나눠 대사만 얼굴 달린 말풍선으로 그린다. 화자를 알 수 없으면 얼굴을 붙이지 않는다.
  const segments =
    !props.storyMode && !editing && parsed.body
      ? segmentReply(parsed.body, { source: "assistant", images: props.bodyImages, slotAt: inlineSplit?.at, streaming, speakers })
      : null;

  if (props.storyMode) {
    return (
      <div data-reader-reply={visibleReply} className="group flex flex-col gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <FaceImg src={props.avatarUrl} face={props.avatarFace} name={props.characterName} className="size-6" />
          <span className="text-sm font-semibold">{props.characterName}</span>
          {metaChip}
        </div>
        {emotionImage && (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={emotionImage.url} alt={emotionImage.emotion} className="w-44 rounded-xl object-cover sm:w-56" />
        )}
        {editing ? editor : parsed.body ? renderBody(cn("px-1", props.textSizeClass)) : typing}
        {!inlineSplit && sceneImage}
        {photoCard}
        <div className={cn("transition", !isLast && "[@media(hover:hover)]:opacity-0 group-hover:opacity-100 group-focus-within:opacity-100")}>{!editing && assistantActions}</div>
      </div>
    );
  }

  if (segments) {
    return (
      <div data-reader-reply={visibleReply} className="group flex flex-col gap-1.5">
        {metaChip && <div className="flex flex-wrap items-center gap-2">{metaChip}</div>}
        <ReplySegments
          segments={segments}
          character={{ name: props.characterName, imageUrl: faceUrl, imageFace: faceFrame, imageCaption: faceCaption }}
          resolveSpeaker={props.resolveSpeaker}
          textClassName={props.textSizeClass}
          slot={inlineSplit?.node}
        />
        {!inlineSplit && sceneImage}
        {photoCard}
        <div className={cn("transition", !isLast && "[@media(hover:hover)]:opacity-0 group-hover:opacity-100 group-focus-within:opacity-100")}>{assistantActions}</div>
      </div>
    );
  }

  return (
    <div data-reader-reply={visibleReply} className="group flex gap-3">
      <Face url={faceUrl} face={faceFrame} name={props.characterName} caption={faceCaption} className="mt-0.5 size-9" />
      <div className="flex min-w-0 flex-1 flex-col gap-1.5">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-sm font-semibold">{props.characterName}</span>
          {metaChip}
        </div>
        {editing ? (
          editor
        ) : (
          <div className="rounded-2xl rounded-tl-md bg-card px-4 py-3 ring-1 ring-border">
            {parsed.body ? renderBody(props.textSizeClass) : typing}
          </div>
        )}
        {!inlineSplit && sceneImage}
        {photoCard}
        <div className={cn("transition", !isLast && "[@media(hover:hover)]:opacity-0 group-hover:opacity-100 group-focus-within:opacity-100")}>{!editing && assistantActions}</div>
      </div>
    </div>
  );
}

export const MessageItem = memo(MessageItemInner);
