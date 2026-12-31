"use client";

import { useId, useState, type ReactNode, type Ref, type RefObject } from "react";
import { ArrowDown, Asterisk, ChevronDown, ChevronsDown, ImagePlus, Loader2, PenLine, Plus, Slash, Sparkles, Square } from "lucide-react";
import { toast } from "sonner";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import type { PublicCommand } from "@/lib/chat-commands";
import type { MessageCost } from "@/lib/chat/pricing";
import { CHAT_MESSAGE_MAX, POINT_NAME, type OutputMultiplier } from "@/lib/config";
import { withJosa } from "@/lib/josa";
import { multiplierLabel } from "@/lib/model-output";
import { cn } from "@/lib/utils";
import { CommandNotice, useCommandPalette } from "./command-palette";
import type { FreeReplies } from "@/lib/free-replies";
import { costLabel, ModelList } from "./model-picker";
import { StoryComposer, StoryReplies, type StoryChoice } from "./story";
import { BESIDE_ART, COLUMNS, QUIET_LINE, REPLIES_FIT, SCROLL } from "./story-layout";
import type { ChatModelInfo, ChatPass } from "./types";

/** 지금 설정으로 메시지를 한 번 보낼 때 받는 값 (서버가 차감하는 값과 같은 계산) */
export type CostBreakdown = MessageCost & {
  multiplier: OutputMultiplier;
  /** 답변 길이를 직접 고르지 않아 제작자 권장값을 쓰는 중 */
  recommended: boolean;
};

type PriceProps = {
  models: ChatModelInfo[];
  modelId: string;
  onModelChange: (id: string) => void;
  recommendedModelId: string | null;
  passes: ChatPass[];
  freeReply: FreeReplies | null;
  cost: CostBreakdown | null;
  /** 모델별 1회 값 (지금 설정 그대로일 때) */
  priceOf: (model: ChatModelInfo) => number;
  /** 답변 길이·생각을 고정가가 붙지 않는 기본으로 바꾼다 */
  onBaseLength: () => void;
  /** 이번 답변에 함께 만들 장면 이미지 값 (없으면 0) */
  imageCost: number;
  /** 이 방에서 쓸 수 있는 크라운 */
  points: number;
  /** 오늘 남은 출석 무료 답변 */
  freeLeft: number;
  /** 지금 값으로 몇 번 더 보낼 수 있는지 */
  remaining: string;
  /** 1회 값과 남은 크라운 대신 보일 글 (차감하지 않는 관리자 테스트 방) */
  priceLabel?: string;
  onCharge?: () => void;
  bonusOnly: boolean;
};

type Props = PriceProps & {
  characterName: string;
  placeholder: string;
  busy: boolean;
  input: string;
  setInput: (v: string) => void;
  onSend: (text: string) => void;
  onContinue: () => void;
  onStop: () => void;
  stopping: boolean;
  reconnecting: boolean;
  onLatest?: () => void;
  /** 입력창 (추천 답장을 고르면 대화 화면이 여기에 글을 넣고 커서를 옮긴다) */
  textareaRef: RefObject<HTMLTextAreaElement | null>;
  /** 고를 수 있는 답장. 첫 턴에는 제작자가 준비한 것, 그 뒤에는 '추천 답장'으로 받은 것이다 */
  choices: readonly StoryChoice[];
  choicesRef?: Ref<HTMLUListElement>;
  /** 누르면 바로 전송되는 첫 답장인지. 아니면 입력창에 들어간다 */
  instant: boolean;
  onPick: (text: string) => void;
  /** 받은 추천 답장을 닫는다. 제작자가 준비한 답장이면 없다 */
  onDismiss?: () => void;
  /** 보내지 못한 답장 안내. quote는 입력창에 돌려놓지 못한 글이다 */
  failed: { message: string; quote?: string } | null;
  onRetry: () => void;
  helping: "suggest" | "impersonate" | null;
  onHelper: (mode: "suggest" | "impersonate") => void;
  /** 이번 답변 장면 이미지 토글. 채팅 이미지가 꺼졌거나 자동 생성·본문 장면 이미지가 켜져 있으면 null */
  image: { on: boolean; cost: number } | null;
  onImageChange: (on: boolean) => void;
  /** 이 작품 단축어 ("/" 목록에서 기본 단축어 위에 보여 준다) */
  commands: PublicCommand[];
  /** 입력창 아래 한 줄 (첫 화면의 안내) */
  footer?: ReactNode;
  /** 왼쪽 표지가 없는 화면이면 표지 옆 자리 맞춤을 푼다 */
  className?: string;
};

/** 값 줄의 글자 버튼. 보이는 줄은 32px이고 누름 자리는 위아래로 넓혀 44px이다 */
const LINE_BUTTON = "relative inline-flex min-h-8 shrink-0 items-center gap-1 rounded-md text-label text-muted-foreground after:absolute after:-inset-x-1.5 after:-inset-y-1.5 hover:text-foreground disabled:opacity-50 aria-expanded:text-foreground";
const TOOL_CLASS = "min-h-11 w-full justify-start gap-2 px-2.5 text-sm";

/**
 * 회원 대화방의 아랫단. 체험방과 같은 차례로 안내 한 줄, 추천 답장, 입력창을 둔다.
 * 1회 값과 남은 크라운은 늘 안내 줄 오른쪽에 있고, 누르면 모델과 차감 내역이 열린다.
 * 버튼의 aria-label은 고정 문구다 (방문 분석이 대화 화면에서는 aria-label만 읽는다).
 */
export function ChatInput({ textareaRef, choicesRef, ...props }: Props) {
  const { input, setInput, busy } = props;
  const lineId = useId();
  const [toolsOpen, setToolsOpen] = useState(false);
  const [confirmContinue, setConfirmContinue] = useState(false);
  // 입력 맨 앞이 "/"로 시작하고 아직 단축어를 고르지 않았으면 팔레트를 연다 (이 작품 단축어 → 기본 단축어).
  const palette = useCommandPalette({ input, setInput, commands: props.commands, disabled: false, textareaRef });
  const over = input.length - CHAT_MESSAGE_MAX;

  const submit = () => {
    const value = input.trim();
    if (busy || !value) return;
    if (palette.multiple) return void toast.error("단축어는 한 메시지에 하나만 쓸 수 있어요");
    if (over <= 0) props.onSend(value);
  };

  const helperBusy = busy || props.helping !== null;
  const picking = !busy && !input.trim() && props.helping !== "suggest" ? props.choices : [];
  const finding = !busy && props.helping === "suggest";
  /** 안내 줄에 추천·이어가기 대신 글이 놓이는 첫 턴. 두 도구는 대화 도구 안에 둔다 */
  const guided = props.instant && picking.length > 0;
  const addAction = () => {
    const el = textareaRef.current;
    const start = el?.selectionStart ?? input.length;
    const end = el?.selectionEnd ?? start;
    const before = input.slice(0, start);
    const prefix = before && !/\s$/.test(before) ? " *" : "*";
    setInput(before + prefix + input.slice(start, end) + "*" + input.slice(end));
    requestAnimationFrame(() => {
      el?.focus({ preventScroll: true });
      el?.setSelectionRange(start + prefix.length, end + prefix.length);
    });
  };
  const tool = (run: () => void) => () => { setToolsOpen(false); run(); };

  return (
    <div className="relative shrink-0">
      {/* 입력창 위에 뜨는 것. 아랫단은 높이가 모자라면 안에서 스크롤되므로 그 밖에 둔다. */}
      <div className={cn(COLUMNS, "relative z-10")}>
        <div className={cn("relative mx-[var(--catalog-gutter)] lg:mr-0", BESIDE_ART, props.className)}>
          {palette.list}
          {props.onLatest && !palette.open && (
            <Button type="button" variant="outline" size="icon-lg" onClick={props.onLatest} aria-label="최신 답변 보기"
              className="absolute right-0 bottom-3 bg-card shadow-md dark:bg-card"><ArrowDown /></Button>
          )}
        </div>
      </div>
      <div data-chat-composer className={cn("max-h-[calc(var(--room-height,100dvh)-5rem)] border-t pt-2.5 pb-[max(0.5rem,env(safe-area-inset-bottom))]", SCROLL)}>
        <div className={COLUMNS}>
          <div className={cn("px-[var(--catalog-gutter)] lg:px-0", BESIDE_ART, props.className)}>
            {props.failed && !busy && (
              <div role="alert" className="mb-1 flex flex-wrap items-center justify-between gap-x-3 text-sm">
                <div className="min-w-0 flex-1 basis-48">
                  <p className="text-destructive">{props.failed.message}</p>
                  {props.failed.quote && <p className="truncate text-sub text-muted-foreground">{props.failed.quote}</p>}
                </div>
                <Button variant="outline" size="lg" onClick={props.onRetry}>다시 보내기</Button>
              </div>
            )}
            <div className={cn(QUIET_LINE, "min-h-8")}>
              {guided ? <p className="min-w-0">답장을 고르면 바로 전송돼요</p>
                : finding ? <p role="status">답장을 고르고 있어요</p>
                  : (
                    <div className="flex min-w-0 items-center gap-3.5">
                      <button type="button" id={`${lineId}-more`} aria-label="추천" aria-labelledby={`${lineId}-suggest ${lineId}-more`} disabled={helperBusy}
                        onClick={() => props.onHelper("suggest")} className={LINE_BUTTON}>
                        <Sparkles aria-hidden className="size-3.5 max-[379px]:hidden" />
                        <span id={`${lineId}-suggest`}>{picking.length ? "다른 답장" : "추천 답장"}</span>
                      </button>
                      {picking.length > 0 && props.onDismiss
                        ? <button type="button" aria-label="추천 닫기" onClick={props.onDismiss} className={LINE_BUTTON}>닫기</button>
                        : (
                          <button type="button" aria-label="이야기 이어가기" disabled={busy} onClick={() => setConfirmContinue(true)} className={LINE_BUTTON}>
                            <ChevronsDown aria-hidden className="size-3.5 max-[379px]:hidden" />이어가기
                          </button>
                        )}
                    </div>
                  )}
              <ReplyPrice {...props} />
            </div>
            {finding ? (
              <div aria-hidden className={cn("flex flex-col gap-1.5", REPLIES_FIT)}>
                {[0, 1, 2].map(i => <div key={i} className="h-11 animate-pulse rounded-[14px] bg-muted" />)}
              </div>
            ) : picking.length > 0 && !palette.open && (
              <StoryReplies ref={choicesRef} items={picking} onPick={({ text }) => props.onPick(text)} className={REPLIES_FIT} />
            )}
            <CommandNotice command={palette.current} />
            {props.image?.on && (
              <button type="button" className="flex min-h-11 items-center gap-1.5 text-sub font-semibold text-primary" aria-label="이번 답변 이미지 끄기" onClick={() => props.onImageChange(false)}>
                <ImagePlus aria-hidden className="size-4" /> 장면 이미지 · 충전 {costLabel(props.image.cost)} · 끄기
              </button>
            )}
            <StoryComposer value={input} onChange={text => { setInput(text); palette.onInputChange(); }} onSend={submit}
              inputRef={textareaRef} placeholder={props.placeholder} label="메시지 입력" sendLabel="보내기"
              onKey={palette.onKeyDown} onBlur={palette.onBlur} className="gap-1"
              tools={(
                <Popover open={toolsOpen} onOpenChange={setToolsOpen}>
                  <PopoverTrigger asChild>
                    <Button variant="ghost" size="icon" className="-ml-2 h-12 w-11 shrink-0 rounded-full text-muted-foreground" aria-label="대화 도구">
                      <Plus className="size-5" />
                    </Button>
                  </PopoverTrigger>
                  <PopoverContent align="start" side="top" className="max-h-[min(65dvh,var(--radix-popover-content-available-height))] w-64 gap-1 overflow-y-auto p-2">
                    {guided && <>
                      <Button variant="ghost" className={TOOL_CLASS} disabled={helperBusy} onClick={tool(() => props.onHelper("suggest"))} aria-label="추천">
                        <Sparkles /> 추천 답장 <Free />
                      </Button>
                      <Button variant="ghost" className={TOOL_CLASS} disabled={busy} onClick={tool(() => setConfirmContinue(true))} aria-label="이야기 이어가기">
                        <ChevronsDown /> 이어가기
                      </Button>
                    </>}
                    <Button variant="ghost" className={TOOL_CLASS} disabled={helperBusy} onClick={tool(() => props.onHelper("impersonate"))} aria-label="대신 쓰기">
                      <PenLine /> 대신 쓰기 <Free />
                    </Button>
                    <Button variant="ghost" className={TOOL_CLASS} onClick={() => { setToolsOpen(false); addAction(); }} aria-label="행동 묘사 넣기">
                      <Asterisk /> 행동 묘사 넣기
                    </Button>
                    <Button variant="ghost" className={TOOL_CLASS} onClick={tool(palette.openPalette)} aria-label="단축어">
                      <Slash /> 단축어
                    </Button>
                    {props.image && (
                      <Button variant="ghost" className={cn(TOOL_CLASS, props.image.on && "text-primary")}
                        disabled={busy} aria-pressed={props.image.on} aria-label="이번 답변 이미지"
                        onClick={tool(() => props.onImageChange(!props.image?.on))}>
                        <ImagePlus /> 이번 답변 이미지
                        <span className="ml-auto text-xs text-muted-foreground">{props.image.on ? "끄기" : "충전 " + costLabel(props.image.cost)}</span>
                      </Button>
                    )}
                  </PopoverContent>
                </Popover>
              )}
              action={busy ? (
                <Button type="button" size="icon" variant="secondary" className="size-12 shrink-0 rounded-full" disabled={props.stopping} onClick={props.onStop} aria-label="생성 중지">
                  {props.stopping ? <Loader2 className="size-5 animate-spin motion-reduce:animate-none" /> : <Square className="size-4 fill-current" />}
                </Button>
              ) : undefined} />
            {over > 0 && (
              <p role="alert" className="pt-1.5 text-sub text-destructive">
                {over.toLocaleString()}자를 줄여야 보낼 수 있어요 ({input.length.toLocaleString()} / {CHAT_MESSAGE_MAX.toLocaleString()})
              </p>
            )}
            {props.footer}
            <span role="status" className="sr-only">
              {props.stopping ? "생성을 멈추고 있어요" : props.reconnecting ? "답변에 다시 연결하고 있어요" : !busy && props.helping === "impersonate" ? "답장을 준비하고 있어요" : ""}
            </span>
          </div>
        </div>
      </div>
      <AlertDialog open={confirmContinue} onOpenChange={setConfirmContinue}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>이야기를 이어서 진행할까요?</AlertDialogTitle>
            <AlertDialogDescription>
              내 메시지 없이 {withJosa(props.characterName, "가")} 지금 장면을 이어서 써요. {props.cost?.total ? `메시지를 보낼 때와 같은 ${costLabel(props.cost.total)}이 차감돼요.` : "메시지를 보낼 때와 같이 무료예요."}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>취소</AlertDialogCancel>
            <AlertDialogAction onClick={props.onContinue}>이어서 진행</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

function Free() {
  return <span className="ml-auto text-xs text-muted-foreground">무료</span>;
}

/** 보내기 전에 보이는 1회 값과 남은 크라운. 보낼 때 이 값 그대로 한 번만 나간다. 누르면 모델과 차감 내역을 펼친다. */
function ReplyPrice({ models, modelId, onModelChange, recommendedModelId, passes, freeReply, cost, priceOf, onBaseLength, imageCost, points, freeLeft, remaining, priceLabel, onCharge, bonusOnly, busy }: PriceProps & { busy: boolean }) {
  const id = useId();
  const [open, setOpen] = useState(false);
  if (!cost) return null;
  const rows = [
    { label: cost.coveredByPass ? "모델 (무제한 이용권 적용)" : cost.freeReply ? "모델 (출석 무료 답변)" : "모델", value: costLabel(cost.base), show: true },
    {
      label: `긴 답변 ${multiplierLabel(cost.multiplier)}${cost.recommended ? " (제작자 권장)" : ""}`,
      value: `+${costLabel(cost.length)}`,
      show: cost.length > 0,
    },
    { label: "생각", value: `+${costLabel(cost.thinking)}`, show: cost.thinking > 0 },
    { label: "유저노트 확장", value: `+${costLabel(cost.note)}`, show: cost.note > 0 },
    { label: "세부기억 추가", value: `+${costLabel(cost.memory)}`, show: cost.memory > 0 },
    { label: "장면 이미지", value: `+${costLabel(imageCost)}`, show: imageCost > 0 },
  ].filter((r) => r.show);
  const total = cost.total + imageCost;
  const extra = cost.length + cost.thinking;
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button type="button" id={id} disabled={busy} aria-label="모델 선택" aria-labelledby={`${id}-value ${id}`} className={cn(LINE_BUTTON, "ml-auto tabular-nums disabled:opacity-100")}>
          <span id={`${id}-value`}>{priceLabel ?? <>1회 {costLabel(total)} · {!total && cost.freeReply ? `오늘 ${freeLeft}회` : points.toLocaleString()} 남음</>}</span>
          <ChevronDown aria-hidden className="size-3" />
        </button>
      </PopoverTrigger>
      <PopoverContent side="top" align="end" className="max-h-[min(70dvh,var(--radix-popover-content-available-height))] w-[min(22rem,calc(100vw-1.5rem))] gap-2 overflow-y-auto p-2 text-sub break-keep">
        <ModelList models={models} value={modelId} recommendedId={recommendedModelId} passes={passes} freeReply={freeReply} priceOf={priceOf}
          onChange={next => { setOpen(false); onModelChange(next); }} />
        <div className="flex flex-col gap-1 border-t px-2.5 pt-1">
          <details>
            <summary className="flex min-h-11 cursor-pointer items-center justify-between gap-3 text-muted-foreground hover:text-foreground">
              <span>1회 차감 내역</span><span className="flex items-center gap-1">{remaining}<ChevronDown aria-hidden className="size-3" /></span>
            </summary>
            <div className="flex flex-col gap-1.5 pb-2 text-muted-foreground">
              {rows.map(r => (
                <p key={r.label} className="flex justify-between gap-4 text-foreground">
                  <span>{r.label}</span>
                  <span className="shrink-0 tabular-nums">{r.value}</span>
                </p>
              ))}
              <p>보낼 때 이 값만 나가요. 답변이 길어져도 더 받지 않아요. 횟수는 지금 설정이 그대로일 때예요.</p>
              {cost.freeReply && <p>무료 답변은 출석한 날 자정까지 쓸 수 있어요. 다 쓰면 모델 값을 받아요.</p>}
              {bonusOnly && <p>이 캐릭터는 보너스 {POINT_NAME}으로만 차감돼요.</p>}
              {imageCost > 0 && <p>장면 이미지는 충전한 {POINT_NAME}에서만 차감되고, 만들지 못하면 돌려드려요. 횟수에서는 뺐어요.</p>}
            </div>
          </details>
          {extra > 0 && (
            <Button type="button" variant="secondary" size="lg" onClick={() => { setOpen(false); onBaseLength(); }}>
              기본 길이로 바꾸기 · 1회 {costLabel(total - extra)}
            </Button>
          )}
          {onCharge && <Button type="button" variant="outline" size="lg" aria-label="충전과 혜택 보기" onClick={() => { setOpen(false); onCharge(); }}>{points.toLocaleString()}{POINT_NAME} 보유 · 충전과 혜택</Button>}
        </div>
      </PopoverContent>
    </Popover>
  );
}
