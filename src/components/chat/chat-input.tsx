"use client";

import { useState, type RefObject } from "react";
import { ArrowUp, FastForward, ImagePlus, Lightbulb, PenLine, Slash, Square } from "lucide-react";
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
import { CHAT_MESSAGE_MAX, LOREBOOK_EXTRA_COST, LOREBOOK_FREE_ENTRIES, OUTPUT_TOKEN_UNIT, POINT_NAME, THINKING_BASE_TOKENS } from "@/lib/config";
import { withJosa } from "@/lib/josa";
import { cn } from "@/lib/utils";
import { CommandNotice, useCommandPalette } from "./command-palette";
import { costLabel, ModelPicker } from "./model-picker";
import type { ChatModelInfo, ChatPass } from "./types";

export type CostBreakdown = {
  base: number;
  note: number;
  memory: number;
  /** 보내기 전에 받는 몫 */
  total: number;
  /** 답변이 끝난 뒤 실제 토큰 수로 더 받을 수 있는 출력·생각 추가 차감의 최대 (0이면 없음) */
  extraMax: number;
  outputMax: number;
  thinkingMax: number;
  /** 기본을 넘친 출력 100토큰당 추가 차감 */
  outputUnit: number;
  /** 기본(200)을 넘친 생각 100토큰당 추가 차감 (생각 추가 차감이 없으면 0) */
  thinkingUnit: number;
  /** 기본 차감에 들어 있는 출력 토큰 (모델 기본 출력) */
  baseTokens: number;
  /** 지금 출력량 배수의 출력 토큰 상한 */
  outputTokens: number;
  coveredByPass: boolean;
  /** 로어북을 무료 개수보다 많이 적용할 수 있는지 */
  lorebookExtra: boolean;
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
  /** 입력창 (추천 답변을 고르면 대화 화면이 여기에 글을 넣고 커서를 옮긴다) */
  textareaRef: RefObject<HTMLTextAreaElement | null>;
  models: ChatModelInfo[];
  modelId: string;
  onModelChange: (id: string) => void;
  recommendedModelId: string | null;
  passes: ChatPass[];
  cost: CostBreakdown | null;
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
 * 입력창: 위 도구 줄(모델·단축어·추천·대신 쓰기·이미지), 아래 입력 줄(행동 묘사·글·예상 차감·보내기).
 * 예상 차감은 보내기 버튼 바로 옆에 두고 눌러서 내역을 본다 (휴대폰에서도 열리게 툴팁 대신 팝오버).
 * 도구 버튼의 aria-label은 고정 문구다 (방문 분석이 대화 화면에서는 aria-label만 읽는다).
 */
export function ChatInput(props: Props) {
  const { input, setInput, busy, disabled, textareaRef } = props;
  const [confirmContinue, setConfirmContinue] = useState(false);
  // 입력 맨 앞이 "/"로 시작하고 아직 단축어를 고르지 않았으면 팔레트를 연다 (이 작품 단축어 → 기본 단축어).
  const palette = useCommandPalette({ input, setInput, commands: props.commands, disabled, textareaRef });

  const submit = () => {
    if (busy || disabled) return;
    const value = input.trim();
    if (!value) return setConfirmContinue(true);
    if (palette.multiple) return void toast.error("단축어는 한 메시지에 하나만 쓸 수 있어요");
    if (value.length > CHAT_MESSAGE_MAX) {
      return void toast.error(`${(value.length - CHAT_MESSAGE_MAX).toLocaleString()}자를 줄여야 보낼 수 있어요`);
    }
    props.onSend(value);
  };

  const over = input.length > CHAT_MESSAGE_MAX;

  return (
    <div className="shrink-0 border-t border-border/60 bg-background/95 px-3 pb-[max(env(safe-area-inset-bottom),0.75rem)] pt-2 sm:px-4">
      <div className="mx-auto flex w-full max-w-[40rem] flex-col gap-2">
        <div className="scrollbar-none -mx-1 flex min-w-0 items-center gap-1.5 overflow-x-auto px-1">
          <ModelPicker
            models={props.models}
            value={props.modelId}
            onChange={props.onModelChange}
            recommendedId={props.recommendedModelId}
            passes={props.passes}
            disabled={disabled}
          />
          <Button
            variant="outline"
            size="sm"
            className={TOOL_CLASS}
            disabled={disabled}
            onMouseDown={(e) => e.preventDefault()}
            onClick={palette.openPalette}
            aria-label="단축어"
          >
            <Slash className="size-3.5" />
            <span className="hidden sm:inline">단축어</span>
          </Button>
          <Button
            variant="outline"
            size="sm"
            className={TOOL_CLASS}
            disabled={busy || disabled || props.helping !== null}
            onClick={() => props.onHelper("suggest")}
            aria-label="추천"
          >
            <Lightbulb className="size-3.5" /> {props.helping === "suggest" ? "생각 중…" : "추천"}
          </Button>
          <Button
            variant="outline"
            size="sm"
            className={TOOL_CLASS}
            disabled={busy || disabled || props.helping !== null}
            onClick={() => props.onHelper("impersonate")}
            aria-label="대신 쓰기"
          >
            <PenLine className="size-3.5" /> {props.helping === "impersonate" ? "쓰는 중…" : "대신 쓰기"}
          </Button>
          {props.image && (
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  variant="outline"
                  size="sm"
                  className={cn(
                    TOOL_CLASS,
                    props.image.on && "border-primary/40 bg-primary/10 text-primary hover:bg-primary/15 hover:text-primary aria-expanded:text-primary",
                  )}
                  disabled={disabled}
                  aria-pressed={props.image.on}
                  aria-label="이번 답변 이미지"
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => props.onImageChange(!props.image?.on)}
                >
                  <ImagePlus className="size-3.5" /> 이미지
                </Button>
              </TooltipTrigger>
              <TooltipContent>
                이번 답변 장면을 이미지로 함께 만들어요 · 충전 {costLabel(props.image.cost)}
              </TooltipContent>
            </Tooltip>
          )}
        </div>

        <div className="relative flex flex-col gap-2 rounded-2xl border border-border bg-card p-2 shadow-xs focus-within:border-primary/50">
          {palette.list}

          <CommandNotice command={palette.current} />
          {props.image?.on && (
            <div className="flex items-center gap-1.5 px-1 text-[11px] text-primary">
              <ImagePlus className="size-3" /> 이번 답변 장면을 이미지로 함께 만들어요 ({costLabel(props.image.cost)})
            </div>
          )}

          <div className="flex items-end gap-1">
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  variant="ghost"
                  size="icon"
                  className="size-8 shrink-0 text-lg"
                  disabled={disabled}
                  onClick={() => setInput(`${input}${input && !input.endsWith(" ") ? " " : ""}**`)}
                  aria-label="행동 묘사 넣기"
                >
                  *
                </Button>
              </TooltipTrigger>
              <TooltipContent>행동·상황은 *별표* 사이에 쓰세요</TooltipContent>
            </Tooltip>
            <textarea
              ref={textareaRef}
              value={input}
              disabled={disabled}
              onChange={(e) => {
                setInput(e.target.value);
                palette.onInputChange();
              }}
              onBlur={palette.onBlur}
              onKeyDown={(e) => {
                if (palette.onKeyDown(e)) return;
                if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                  e.preventDefault();
                  submit();
                }
              }}
              rows={1}
              aria-label="메시지 입력"
              placeholder={disabled ? "지금은 메시지를 보낼 수 없어요" : `${props.characterName}에게 메시지 보내기 · / 단축어`}
              className="field-sizing-content max-h-40 min-h-8 min-w-0 flex-1 resize-none bg-transparent py-1.5 text-base outline-none placeholder:truncate placeholder:text-muted-foreground disabled:cursor-not-allowed sm:text-[15px]"
            />
            {props.cost && !disabled && (
              <CostButton cost={props.cost} bonusOnly={props.bonusOnly} imageCost={props.image?.on ? props.image.cost : 0} />
            )}
            {busy ? (
              <Button size="icon" variant="secondary" className="size-8 shrink-0 rounded-full" onClick={props.onStop} aria-label="생성 중지">
                <Square className="size-3.5 fill-current" />
              </Button>
            ) : (
              <Tooltip>
                <TooltipTrigger asChild>
                  <Button
                    size="icon"
                    className="bg-brand size-8 shrink-0 rounded-full text-white"
                    disabled={disabled || over}
                    onClick={submit}
                    aria-label={input.trim() ? "보내기" : "이야기 이어가기"}
                  >
                    {input.trim() ? <ArrowUp className="size-4" /> : <FastForward className="size-4" />}
                  </Button>
                </TooltipTrigger>
                <TooltipContent>{input.trim() ? "보내기" : "입력 없이 이야기 이어가기"}</TooltipContent>
              </Tooltip>
            )}
          </div>
          {over && (
            <p className="px-1 text-[11px] text-destructive">
              {(input.length - CHAT_MESSAGE_MAX).toLocaleString()}자를 줄여야 보낼 수 있어요 ({input.length.toLocaleString()} /{" "}
              {CHAT_MESSAGE_MAX.toLocaleString()})
            </p>
          )}
        </div>
      </div>

      <AlertDialog open={confirmContinue} onOpenChange={setConfirmContinue}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>이야기를 이어서 진행할까요?</AlertDialogTitle>
            <AlertDialogDescription>
              내 메시지 없이 {withJosa(props.characterName, "가")} 지금 장면을 이어서 써요. 메시지를 보낼 때와 같은 {POINT_NAME}이 차감돼요.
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

const TOOL_CLASS = "h-8 shrink-0 gap-1 rounded-full px-2.5 text-xs font-medium text-foreground/80";

/**
 * 보내기 버튼 옆 예상 차감. 출력·생각 추가 차감이 있는 설정이면 답변 뒤에 받을 수 있는 최대까지 더해 '최대'로 보여 준다.
 * 누르면 내역을 펼친다.
 */
function CostButton({ cost, bonusOnly, imageCost }: { cost: CostBreakdown; bonusOnly: boolean; imageCost: number }) {
  const rows = [
    { label: cost.coveredByPass ? "기본 (무제한 이용권 적용)" : "기본", value: costLabel(cost.base), show: true },
    { label: "유저노트 확장", value: costLabel(cost.note), show: cost.note > 0 },
    { label: "세부기억 추가", value: costLabel(cost.memory), show: cost.memory > 0 },
    { label: "장면 이미지", value: costLabel(imageCost), show: imageCost > 0 },
    { label: "출력량 (답변 뒤)", value: `최대 +${costLabel(cost.outputMax)}`, show: cost.outputMax > 0 },
    { label: "생각 (답변 뒤)", value: `최대 +${costLabel(cost.thinkingMax)}`, show: cost.thinkingMax > 0 },
  ].filter((r) => r.show);
  const atMost = cost.extraMax > 0;
  const total = cost.total + imageCost + cost.extraMax;
  return (
    <Popover>
      <PopoverTrigger asChild>
        <button
          type="button"
          aria-label="예상 차감 내역"
          className="flex h-8 shrink-0 flex-col items-end justify-center rounded-lg px-1.5 text-right leading-none hover:bg-muted aria-expanded:bg-muted"
        >
          <span className="text-[10px] text-muted-foreground">{atMost && total > 0 ? "보내면 최대" : "보내면"}</span>
          <span className="mt-0.5 text-xs font-semibold text-primary tabular-nums">{costLabel(total)}</span>
        </button>
      </PopoverTrigger>
      <PopoverContent side="top" align="end" className="w-72 gap-1.5 text-xs">
        <p className="font-semibold">메시지 1회 {atMost ? "최대 " : ""}예상 차감</p>
        {rows.map((r) => (
          <p key={r.label} className="flex justify-between gap-4">
            <span className="text-muted-foreground">{r.label}</span>
            <span className="tabular-nums">{r.value}</span>
          </p>
        ))}
        {cost.outputMax > 0 && (
          <p className="text-muted-foreground">
            출력이 기본 {cost.baseTokens.toLocaleString()} 토큰을 넘으면 {OUTPUT_TOKEN_UNIT} 토큰 구간당 {costLabel(cost.outputUnit)}을 답변이 끝난 뒤 실제
            토큰 수로 받아요({cost.outputTokens.toLocaleString()} 토큰까지).
          </p>
        )}
        {cost.thinkingMax > 0 && (
          <p className="text-muted-foreground">
            생각이 {THINKING_BASE_TOKENS} 토큰을 넘으면 {OUTPUT_TOKEN_UNIT} 토큰 구간당 {costLabel(cost.thinkingUnit)}을 답변이 끝난 뒤 받아요.
          </p>
        )}
        {cost.lorebookExtra && (
          <p className="text-muted-foreground">
            로어북이 {LOREBOOK_FREE_ENTRIES}개보다 많이 적용되면 실제 적용된 개수만큼 개당 {LOREBOOK_EXTRA_COST}
            {POINT_NAME}이 더해져요.
          </p>
        )}
        {bonusOnly && <p className="text-muted-foreground">이 캐릭터는 보너스 {POINT_NAME}으로만 차감돼요.</p>}
        {imageCost > 0 && <p className="text-muted-foreground">장면 이미지는 충전한 {POINT_NAME}에서만 차감돼요.</p>}
        <p className="text-muted-foreground">추천·대신 쓰기는 {POINT_NAME}이 차감되지 않아요.</p>
      </PopoverContent>
    </Popover>
  );
}
