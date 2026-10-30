"use client";

import { useRef, useState } from "react";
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
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { parseShortcut, SHORTCUTS, type Shortcut } from "@/lib/chat-format";
import { CHAT_MESSAGE_MAX, LOREBOOK_EXTRA_COST, LOREBOOK_FREE_ENTRIES, OUTPUT_TOKEN_UNIT, POINT_NAME, THINKING_BASE_TOKENS } from "@/lib/config";
import { withJosa } from "@/lib/josa";
import { cn } from "@/lib/utils";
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
  chips: string[];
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
};

/** 입력창: 단축어(/) 팔레트, 빈 입력 이어쓰기, 이번 답변 이미지 토글, 모델·예상 차감 표시 */
export function ChatInput(props: Props) {
  const { input, setInput, busy, disabled } = props;
  const [paletteIndex, setPaletteIndex] = useState(0);
  const [paletteDismissed, setPaletteDismissed] = useState(false);
  /** 단축어 버튼으로 연 팔레트 (입력과 상관없이 전체 목록) */
  const [forced, setForced] = useState(false);
  const [confirmContinue, setConfirmContinue] = useState(false);
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  // 입력 맨 앞이 "/"로 시작하고 아직 단축어를 고르지 않았으면 팔레트를 연다.
  const typed = input.trimStart();
  const current = parseShortcut(input).shortcut;
  const query = !current && typed.startsWith("/") && !/\s/.test(typed) ? typed.slice(1).toLowerCase() : null;
  const options: Shortcut[] = forced
    ? [...SHORTCUTS]
    : query === null
      ? []
      : SHORTCUTS.filter((s) => !query || s.command.slice(1).toLowerCase().includes(query) || s.label.includes(query));
  const paletteOpen = (forced || !paletteDismissed) && options.length > 0 && !disabled;

  const choose = (shortcut: Shortcut) => {
    // 한 메시지에 단축어는 하나만: 이미 쓴 단축어나 입력 중인 "/..."를 바꿔 끼운다.
    const { rest } = parseShortcut(input);
    const body = current ? rest : typed.startsWith("/") && !/\s/.test(typed) ? "" : input.trim();
    setInput(`${shortcut.command} ${body}`.trimEnd() + " ");
    setPaletteIndex(0);
    setForced(false);
    textareaRef.current?.focus();
  };

  const submit = () => {
    if (busy || disabled) return;
    const value = input.trim();
    if (!value) return setConfirmContinue(true);
    if (parseShortcut(value).multiple) return void toast.error("단축어는 한 메시지에 하나만 쓸 수 있어요");
    if (value.length > CHAT_MESSAGE_MAX) {
      return void toast.error(`${(value.length - CHAT_MESSAGE_MAX).toLocaleString()}자를 줄여야 보낼 수 있어요`);
    }
    props.onSend(value);
  };

  const openPalette = () => {
    if (current) return void toast.message("단축어는 한 메시지에 하나만 쓸 수 있어요", { description: "입력 맨 앞의 단축어를 지우고 다시 골라 주세요." });
    setPaletteIndex(0);
    setForced(true);
    textareaRef.current?.focus();
  };

  const over = input.length > CHAT_MESSAGE_MAX;

  return (
    <div className="shrink-0 border-t border-border/60 bg-background/95 px-3 pb-[max(env(safe-area-inset-bottom),0.75rem)] pt-2 sm:px-4">
      <div className="mx-auto flex w-full max-w-3xl flex-col gap-2">
        {props.chips.length > 0 && !disabled && (
          <div className="scrollbar-none flex gap-2 overflow-x-auto">
            {props.chips.map((s) => (
              <button
                key={s}
                type="button"
                onClick={() => setInput(s)}
                className="shrink-0 rounded-full border border-border bg-card px-3 py-1.5 text-xs text-foreground/90 hover:border-primary/50"
              >
                {s}
              </button>
            ))}
          </div>
        )}

        <div className="relative flex flex-col gap-2 rounded-2xl border border-border bg-card p-2 focus-within:border-primary/50">
          {paletteOpen && (
            <div
              role="listbox"
              aria-label="단축어"
              className="absolute inset-x-0 bottom-full mb-2 overflow-hidden rounded-xl border border-border bg-popover p-1 shadow-lg"
            >
              <p className="px-2.5 pb-1 pt-1.5 text-[11px] text-muted-foreground">단축어 · 한 메시지에 하나만 쓸 수 있어요</p>
              {options.map((s, i) => (
                <button
                  key={s.command}
                  type="button"
                  role="option"
                  aria-selected={i === paletteIndex}
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => choose(s)}
                  className={cn(
                    "flex w-full flex-col items-start rounded-lg px-2.5 py-2 text-left",
                    i === paletteIndex ? "bg-accent" : "hover:bg-accent/60",
                  )}
                >
                  <span className="text-sm font-medium">
                    {s.label} <span className="ml-1 text-xs font-normal text-muted-foreground">{s.command}</span>
                  </span>
                  <span className="text-xs text-muted-foreground">{s.description}</span>
                </button>
              ))}
            </div>
          )}

          {current && (
            <div className="flex items-center gap-1.5 px-1 text-[11px] text-primary">
              <Slash className="size-3" /> {current.label} 단축어가 이번 답변에 적용돼요
            </div>
          )}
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
                setPaletteDismissed(false);
                setForced(false);
                setPaletteIndex(0);
              }}
              onBlur={() => setForced(false)}
              onKeyDown={(e) => {
                if (paletteOpen) {
                  if (e.key === "ArrowDown") {
                    e.preventDefault();
                    return setPaletteIndex((i) => (i + 1) % options.length);
                  }
                  if (e.key === "ArrowUp") {
                    e.preventDefault();
                    return setPaletteIndex((i) => (i - 1 + options.length) % options.length);
                  }
                  if ((e.key === "Enter" || e.key === "Tab") && !e.nativeEvent.isComposing) {
                    e.preventDefault();
                    return choose(options[Math.min(paletteIndex, options.length - 1)]);
                  }
                  if (e.key === "Escape") {
                    e.preventDefault();
                    setForced(false);
                    return setPaletteDismissed(true);
                  }
                }
                if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                  e.preventDefault();
                  submit();
                }
              }}
              rows={1}
              placeholder={disabled ? "지금은 메시지를 보낼 수 없어요" : `${props.characterName}에게 메시지 보내기 · / 단축어`}
              className="field-sizing-content max-h-40 min-h-8 flex-1 resize-none bg-transparent py-1.5 text-[15px] outline-none placeholder:text-muted-foreground disabled:cursor-not-allowed"
            />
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

          <div className="scrollbar-none flex min-w-0 items-center gap-1 overflow-x-auto">
            <ModelPicker
              models={props.models}
              value={props.modelId}
              onChange={props.onModelChange}
              recommendedId={props.recommendedModelId}
              passes={props.passes}
              disabled={disabled}
            />
            <Button
              variant="ghost"
              size="sm"
              className="h-8 shrink-0 rounded-full px-2 text-xs"
              disabled={disabled}
              onMouseDown={(e) => e.preventDefault()}
              onClick={openPalette}
              aria-label="단축어"
            >
              <Slash className="size-3.5" />
              <span className="hidden sm:inline">단축어</span>
            </Button>
            <Button
              variant="ghost"
              size="sm"
              className="h-8 shrink-0 rounded-full px-2 text-xs"
              disabled={busy || disabled || props.helping !== null}
              onClick={() => props.onHelper("suggest")}
            >
              <Lightbulb className="size-3.5" /> {props.helping === "suggest" ? "생각 중…" : "추천"}
            </Button>
            <Button
              variant="ghost"
              size="sm"
              className="h-8 shrink-0 rounded-full px-2 text-xs"
              disabled={busy || disabled || props.helping !== null}
              onClick={() => props.onHelper("impersonate")}
            >
              <PenLine className="size-3.5" /> {props.helping === "impersonate" ? "쓰는 중…" : "대신 쓰기"}
            </Button>
            {props.image && (
              <Tooltip>
                <TooltipTrigger asChild>
                  <Button
                    variant="ghost"
                    size="sm"
                    className={cn(
                      "h-8 shrink-0 rounded-full px-2 text-xs",
                      props.image.on && "bg-primary/15 text-primary hover:bg-primary/20 hover:text-primary",
                    )}
                    disabled={disabled}
                    aria-pressed={props.image.on}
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
            {props.cost && <CostChip cost={props.cost} bonusOnly={props.bonusOnly} imageCost={props.image?.on ? props.image.cost : 0} />}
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

/** 보내기 전 예상 차감. 출력·생각 추가 차감이 있는 설정이면 답변 뒤에 받을 수 있는 최대까지 더해 '최대'로 보여 준다 */
function CostChip({ cost, bonusOnly, imageCost }: { cost: CostBreakdown; bonusOnly: boolean; imageCost: number }) {
  const rows = [
    { label: cost.coveredByPass ? "기본 (무제한 이용권 적용)" : "기본", value: costLabel(cost.base), show: true },
    { label: "유저노트 확장", value: costLabel(cost.note), show: cost.note > 0 },
    { label: "세부기억 추가", value: costLabel(cost.memory), show: cost.memory > 0 },
    { label: "장면 이미지", value: costLabel(imageCost), show: imageCost > 0 },
    { label: "출력량 (답변 뒤)", value: `최대 +${costLabel(cost.outputMax)}`, show: cost.outputMax > 0 },
    { label: "생각 (답변 뒤)", value: `최대 +${costLabel(cost.thinkingMax)}`, show: cost.thinkingMax > 0 },
  ].filter((r) => r.show);
  const atMost = cost.extraMax > 0;
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <button type="button" className="ml-auto shrink-0 rounded-full px-2 py-1 text-[11px] text-muted-foreground hover:bg-accent">
          {atMost ? "최대" : "예상"} {costLabel(cost.total + imageCost + cost.extraMax)}
        </button>
      </TooltipTrigger>
      <TooltipContent className="flex max-w-64 flex-col gap-1 text-xs">
        <p className="font-semibold">메시지 1회 {atMost ? "최대 " : ""}예상 차감</p>
        {rows.map((r) => (
          <p key={r.label} className="flex justify-between gap-4">
            <span>{r.label}</span>
            <span>{r.value}</span>
          </p>
        ))}
        {cost.outputMax > 0 && (
          <p className="opacity-80">
            출력이 기본 {cost.baseTokens.toLocaleString()} 토큰을 넘으면 {OUTPUT_TOKEN_UNIT} 토큰 구간당 {costLabel(cost.outputUnit)}을 답변이 끝난 뒤 실제
            토큰 수로 받아요({cost.outputTokens.toLocaleString()} 토큰까지).
          </p>
        )}
        {cost.thinkingMax > 0 && (
          <p className="opacity-80">
            생각이 {THINKING_BASE_TOKENS} 토큰을 넘으면 {OUTPUT_TOKEN_UNIT} 토큰 구간당 {costLabel(cost.thinkingUnit)}을 답변이 끝난 뒤 받아요.
          </p>
        )}
        {cost.lorebookExtra && (
          <p className="opacity-80">
            로어북이 {LOREBOOK_FREE_ENTRIES}개보다 많이 적용되면 실제 적용된 개수만큼 개당 {LOREBOOK_EXTRA_COST}
            {POINT_NAME}이 더해져요.
          </p>
        )}
        {bonusOnly && <p className="opacity-80">이 캐릭터는 보너스 {POINT_NAME}으로만 차감돼요.</p>}
        {imageCost > 0 && <p className="opacity-80">장면 이미지는 충전한 {POINT_NAME}에서만 차감돼요.</p>}
      </TooltipContent>
    </Tooltip>
  );
}
