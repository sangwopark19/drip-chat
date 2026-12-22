"use client";

import { useId, useRef, useState, type RefObject } from "react";
import { ArrowDown, ArrowUp, Asterisk, ChevronsDown, CircleHelp, ImagePlus, Loader2, PenLine, Plus, Slash, Sparkles, Square } from "lucide-react";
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
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import type { PublicCommand } from "@/lib/chat-commands";
import type { MessageCost } from "@/lib/chat/pricing";
import { CHAT_MESSAGE_MAX, POINT_NAME, type OutputMultiplier } from "@/lib/config";
import { withJosa } from "@/lib/josa";
import { multiplierLabel } from "@/lib/model-output";
import { cn } from "@/lib/utils";
import { CommandNotice, useCommandPalette } from "./command-palette";
import type { FreeReplies } from "@/lib/free-replies";
import { costLabel, ModelPicker } from "./model-picker";
import type { ChatModelInfo, ChatPass } from "./types";

/** 지금 설정으로 메시지를 한 번 보낼 때 받는 값 (서버가 차감하는 값과 같은 계산) */
export type CostBreakdown = MessageCost & {
  multiplier: OutputMultiplier;
  /** 답변 길이를 직접 고르지 않아 제작자 권장값을 쓰는 중 */
  recommended: boolean;
};

type Props = {
  characterName: string;
  busy: boolean;
  disabled: boolean;
  input: string;
  setInput: (v: string) => void;
  onSend: (text: string) => void;
  onContinue: () => void;
  onStop: () => void;
  stopping: boolean;
  reconnecting: boolean;
  onLatest?: () => void;
  /** 입력창 (추천 답변을 고르면 대화 화면이 여기에 글을 넣고 커서를 옮긴다) */
  textareaRef: RefObject<HTMLTextAreaElement | null>;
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
  remaining: string;
  onCharge?: () => void;
  helping: "suggest" | "impersonate" | null;
  onHelper: (mode: "suggest" | "impersonate") => void;
  bonusOnly: boolean;
  /** 이번 답변 장면 이미지 토글. 채팅 이미지가 꺼졌거나 자동 생성·본문 장면 이미지가 켜져 있으면 null */
  image: { on: boolean; cost: number } | null;
  onImageChange: (on: boolean) => void;
  /** 이 작품 단축어 ("/" 목록에서 기본 단축어 위에 보여 준다) */
  commands: PublicCommand[];
};

/**
 * 입력과 전송을 첫 줄에 두고 모델과 1회 차감액은 바로 아래에 둔다.
 * 1회 차감액은 눌러서 내역을 본다 (휴대폰에서도 열리게 툴팁 대신 팝오버).
 * 도구 버튼의 aria-label은 고정 문구다 (방문 분석이 대화 화면에서는 aria-label만 읽는다).
 */
export function ChatInput(props: Props) {
  const { input, setInput, busy, disabled, textareaRef } = props;
  const [toolsOpen, setToolsOpen] = useState(false);
  const composing = useRef(false);
  const [confirmContinue, setConfirmContinue] = useState(false);
  // 입력 맨 앞이 "/"로 시작하고 아직 단축어를 고르지 않았으면 팔레트를 연다 (이 작품 단축어 → 기본 단축어).
  const palette = useCommandPalette({ input, setInput, commands: props.commands, disabled, textareaRef });

  const submit = () => {
    if (busy || disabled || composing.current || confirmContinue) return;
    const value = input.trim();
    if (!value) return setConfirmContinue(true);
    if (palette.multiple) return void toast.error("단축어는 한 메시지에 하나만 쓸 수 있어요");
    if (value.length > CHAT_MESSAGE_MAX) {
      return void toast.error(`${(value.length - CHAT_MESSAGE_MAX).toLocaleString()}자를 줄여야 보낼 수 있어요`);
    }
    props.onSend(value);
  };

  const over = input.length > CHAT_MESSAGE_MAX;

  const helperBusy = busy || disabled || props.helping !== null;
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
  return (
    <div data-chat-composer className="mx-auto w-[calc(100%_-_24px)] max-w-[750px] shrink-0 pb-[max(env(safe-area-inset-bottom),0.75rem)] pt-[5px] sm:w-[calc(100%_-_28px)] sm:pt-1.5">
      <div className="relative rounded-[18px] border bg-card px-1.5 py-1 focus-within:border-primary sm:px-2 sm:py-[5px]">
        {palette.list}
        <CommandNotice command={palette.current} />
        {props.image?.on && (
          <button type="button" className="flex min-h-9 items-center gap-1 px-2 text-xs font-semibold text-primary" aria-label="이번 답변 이미지 끄기" onClick={() => props.onImageChange(false)}>
            <ImagePlus className="size-4" /> 장면 이미지 · 충전 {costLabel(props.image.cost)} · 끄기
          </button>
        )}
        <div className="flex items-center gap-px sm:gap-[3px]">
          <Popover open={toolsOpen} onOpenChange={setToolsOpen}>
            <PopoverTrigger asChild>
              <Button variant="ghost" size="icon" className="size-10 shrink-0 rounded-full" disabled={disabled} aria-label="대화 도구">
                <Plus className="size-5" />
              </Button>
            </PopoverTrigger>
            <PopoverContent align="start" side="top" className="max-h-[min(65dvh,var(--radix-popover-content-available-height))] w-64 gap-1 overflow-y-auto p-2">
              <Button variant="ghost" className={TOOL_CLASS} onClick={() => { setToolsOpen(false); palette.openPalette(); }} aria-label="단축어">
                <Slash /> 단축어
              </Button>
              <Button variant="ghost" className={TOOL_CLASS} onClick={() => { setToolsOpen(false); addAction(); }} aria-label="행동 묘사 넣기">
                <Asterisk /> 행동 묘사 넣기
              </Button>
              <Button variant="ghost" className={TOOL_CLASS} disabled={helperBusy}
                onClick={() => { setToolsOpen(false); props.onHelper("impersonate"); }} aria-label="대신 쓰기">
                <PenLine /> 대신 쓰기 <span className="ml-auto text-xs text-muted-foreground">무료</span>
              </Button>
              {props.image && (
                <Button variant="ghost" className={cn(TOOL_CLASS, props.image.on && "text-primary")}
                  disabled={busy} aria-pressed={props.image.on} aria-label="이번 답변 이미지"
                  onClick={() => { setToolsOpen(false); props.onImageChange(!props.image?.on); }}>
                  <ImagePlus /> 이번 답변 이미지
                  <span className="ml-auto text-xs text-muted-foreground">{props.image.on ? "끄기" : "충전 " + costLabel(props.image.cost)}</span>
                </Button>
              )}
            </PopoverContent>
          </Popover>
          <textarea
            ref={textareaRef}
            value={input}
            disabled={disabled}
            onChange={(e) => {
              setInput(e.target.value);
              palette.onInputChange();
            }}
            onCompositionStart={() => { composing.current = true; }}
            onCompositionEnd={() => { composing.current = false; }}
            onBlur={() => { composing.current = false; palette.onBlur(); }}
            onKeyDown={(e) => {
              if (composing.current || e.nativeEvent.isComposing || e.nativeEvent.keyCode === 229) return;
              if (e.key === "Enter" && !e.shiftKey && e.repeat) {
                e.preventDefault();
                return;
              }
              if (palette.onKeyDown(e)) return;
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                submit();
              }
            }}
            rows={1}
            aria-label="메시지 입력"
            placeholder={disabled ? "지금은 메시지를 보낼 수 없어요" : "직접 답장 쓰기"}
            className="field-sizing-content max-h-[min(calc(var(--room-height,100dvh)_/_4),10rem)] min-h-11 min-w-0 flex-1 resize-none bg-transparent px-1.5 py-2.5 text-base leading-6 outline-none placeholder:truncate placeholder:text-muted-foreground disabled:cursor-not-allowed sm:px-2.5"
          />
          {props.onLatest ? (
            <Button type="button" variant="secondary" size="sm" onClick={props.onLatest} className="h-10 shrink-0 gap-1 rounded-full px-2" aria-label="최신 답변 보기">
              <span className="hidden min-[380px]:inline">최신{" "}<span className="hidden sm:inline">답변</span></span><ArrowDown />
            </Button>
          ) : (
            <Tooltip>
              <TooltipTrigger asChild>
                <Button variant="ghost" size="icon" className="size-10 shrink-0 rounded-full" disabled={helperBusy}
                  onClick={() => props.onHelper("suggest")} aria-label="추천">
                  {props.helping ? <Loader2 className="animate-spin motion-reduce:animate-none" /> : <Sparkles className="size-5" />}
                </Button>
              </TooltipTrigger>
              <TooltipContent>답장 추천 · 무료</TooltipContent>
            </Tooltip>
          )}
          {busy ? (
            <Button size="icon" variant="secondary" className="size-10 shrink-0 rounded-full" disabled={props.stopping} onClick={props.onStop} aria-label="생성 중지">
              {props.stopping ? <Loader2 className="animate-spin motion-reduce:animate-none" /> : <Square className="size-4 fill-current" />}
            </Button>
          ) : (
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  className={cn("h-10 shrink-0 gap-1 rounded-full px-2.5", input.trim() && "size-10 p-0")}
                  disabled={disabled || over}
                  onClick={submit}
                  aria-label={input.trim() ? "보내기" : "이야기 이어가기"}
                >
                  {input.trim() ? <ArrowUp className="size-5" /> : <><span className={cn("max-[349px]:sr-only", props.onLatest && "max-sm:sr-only")}>이어가기</span><ChevronsDown /></>}
                </Button>
              </TooltipTrigger>
              <TooltipContent>{input.trim() ? "보내기" : "입력 없이 이야기 이어가기"}</TooltipContent>
            </Tooltip>
          )}
        </div>
        <div className="flex min-h-8 min-w-0 items-center justify-between gap-1 px-1.5 text-[13px] sm:min-h-[33px] sm:px-2 sm:text-sm">
          <ModelPicker models={props.models} value={props.modelId} onChange={props.onModelChange}
            recommendedId={props.recommendedModelId} passes={props.passes} freeReply={props.freeReply} priceOf={props.priceOf} disabled={disabled || busy} />
          {props.cost && !disabled && (
            <CostButton remaining={props.remaining} onCharge={props.onCharge} cost={props.cost} bonusOnly={props.bonusOnly} imageCost={props.imageCost} onBaseLength={props.onBaseLength} />
          )}
        </div>
        {over && (
          <p role="alert" className="px-2 py-1 text-xs text-destructive">
            {(input.length - CHAT_MESSAGE_MAX).toLocaleString()}자를 줄여야 보낼 수 있어요 ({input.length.toLocaleString()} / {CHAT_MESSAGE_MAX.toLocaleString()})
          </p>
        )}
        <span role="status" className="sr-only">
          {props.stopping ? "생성을 멈추고 있어요" : props.reconnecting ? "답변에 다시 연결하고 있어요" : busy ? "답변을 생성하고 있어요" : props.helping ? "답장을 준비하고 있어요" : ""}
        </span>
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

const TOOL_CLASS = "min-h-11 w-full justify-start gap-2 px-2.5 text-sm";

/** 입력창 아래 1회 차감액. 보낼 때 이 값 그대로 한 번만 나간다. 누르면 내역을 펼친다. */
function CostButton({ cost, bonusOnly, imageCost, remaining, onCharge, onBaseLength }: {
  cost: CostBreakdown; bonusOnly: boolean; imageCost: number; remaining: string; onCharge?: () => void; onBaseLength: () => void;
}) {
  const costId = useId();
  const [open, setOpen] = useState(false);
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
        <button
          type="button"
          id={costId}
          aria-label="1회 차감 내역"
          aria-labelledby={`${costId}-value ${costId}`}
          className="flex min-h-8 shrink-0 items-center gap-1 rounded-md font-semibold text-primary tabular-nums hover:bg-muted aria-expanded:bg-muted"
        >
          <span id={`${costId}-value`} className="flex flex-col items-end text-xs leading-tight sm:flex-row sm:items-center sm:gap-2 sm:text-[13px]">
            <span>{remaining}</span>
            <span className="font-medium text-muted-foreground">1회 {costLabel(total)}</span>
          </span><CircleHelp className="size-3.5" />
        </button>
      </PopoverTrigger>
      <PopoverContent side="top" align="end" className="max-h-[min(65dvh,var(--radix-popover-content-available-height))] w-72 gap-2 overflow-y-auto text-[13px] break-keep">
        <p className="flex justify-between gap-4 font-semibold">
          <span>메시지 1회</span>
          <span className="tabular-nums">{costLabel(total)}</span>
        </p>
        <p className="text-muted-foreground">보낼 때 이 값만 나가요. 답변이 길어져도 더 받지 않아요.</p>
        {rows.length > 1 && rows.map((r) => (
          <p key={r.label} className="flex justify-between gap-4">
            <span className="text-muted-foreground">{r.label}</span>
            <span className="shrink-0 tabular-nums">{r.value}</span>
          </p>
        ))}
        {cost.freeReply && <p className="text-muted-foreground">무료 답변은 출석한 날 자정까지 쓸 수 있어요. 다 쓰면 모델 값을 받아요.</p>}
        {extra > 0 && (
          <Button type="button" variant="secondary" onClick={() => { setOpen(false); onBaseLength(); }}>
            기본 길이로 바꾸기 · 1회 {costLabel(total - extra)}
          </Button>
        )}
        <p className="text-muted-foreground">{remaining} · 지금 설정이 그대로일 때예요.{imageCost > 0 && " 장면 이미지는 횟수에서 뺐어요."}</p>
        {bonusOnly && <p className="text-muted-foreground">이 캐릭터는 보너스 {POINT_NAME}으로만 차감돼요.</p>}
        {imageCost > 0 && <p className="text-muted-foreground">장면 이미지는 충전한 {POINT_NAME}에서만 차감되고, 만들지 못하면 돌려드려요.</p>}
        <p className="text-muted-foreground">추천·대신 쓰기는 {POINT_NAME}이 차감되지 않아요.</p>
        {onCharge && <Button type="button" variant="secondary" onClick={() => { setOpen(false); onCharge(); }}>이 방에서 충전과 혜택 보기</Button>}
      </PopoverContent>
    </Popover>
  );
}
