"use client";

import { ChevronDown } from "lucide-react";
import { StepSlider } from "@/components/character-editor/form-parts";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import {
  DEFAULT_OUTPUT_MULTIPLIER,
  DEFAULT_THINKING_EFFORT,
  FREE_MEMORY_LIMIT,
  MEMORY_LIMITS,
  OUTPUT_LANGUAGES,
  OUTPUT_MULTIPLIERS,
  POINT_NAME,
  THINKING_EFFORTS,
  THINKING_PRICE_PERCENT,
  type OutputLanguage,
  type OutputMultiplier,
  type ThinkingEffort,
} from "@/lib/config";
import {
  isThinkingEffort,
  lengthNote,
  lengthPrice,
  multiplierLabel,
  THINKING_UNSUPPORTED_NOTE,
  thinkingPrice,
  thinkingSupported,
} from "@/lib/model-output";
import { cn } from "@/lib/utils";
import { useChatSettings, type TextSize } from "./settings-store";

export function SettingRow({
  label,
  hint,
  badge,
  children,
}: {
  label: React.ReactNode;
  hint?: React.ReactNode;
  /** 이름 옆 작은 표시 (예: 캐릭터 권장값 적용 중) */
  badge?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-col gap-0.5">
        <div className="flex items-center gap-2">
          <p className="text-sm font-medium">{label}</p>
          {badge && (
            <span className="flex items-center gap-1 rounded-full bg-primary/10 px-2 py-0.5 text-xs font-semibold text-primary">{badge}</span>
          )}
        </div>
        {hint && <p className="text-xs leading-relaxed text-muted-foreground">{hint}</p>}
      </div>
      {children}
    </div>
  );
}

export function Segmented({
  value,
  options,
  onChange,
  disabled,
  label,
}: {
  value: string;
  options: { value: string; label: React.ReactNode }[];
  onChange: (v: string) => void;
  disabled?: boolean;
  label?: string;
}) {
  return (
    <div
      role="radiogroup"
      aria-label={label}
      className={cn("grid gap-1 rounded-lg bg-muted p-1", disabled && "opacity-60")}
      style={{ gridTemplateColumns: `repeat(${options.length}, minmax(0, 1fr))` }}
    >
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          role="radio"
          aria-checked={value === o.value}
          disabled={disabled}
          onClick={() => onChange(o.value)}
          className={cn(
            "min-h-11 rounded-md px-1.5 py-1.5 text-sub font-medium text-muted-foreground transition disabled:cursor-not-allowed",
            value === o.value && "bg-background text-foreground shadow",
          )}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

export function SwitchRow({
  id,
  label,
  hint,
  checked,
  onCheckedChange,
  disabled,
}: {
  id: string;
  label: string;
  hint?: React.ReactNode;
  checked: boolean;
  onCheckedChange: (v: boolean) => void;
  disabled?: boolean;
}) {
  return (
    <div className="flex items-center justify-between gap-4">
      {/* 이름과 설명을 눌러도 바뀐다. 스위치의 누름 자리는 44px이다. */}
      <Label htmlFor={id} className="min-h-11 flex-1 cursor-pointer flex-col items-start justify-center gap-0.5 text-sm font-medium">
        {label}
        {hint && <span className="text-xs leading-relaxed font-normal text-muted-foreground">{hint}</span>}
      </Label>
      <Switch id={id} checked={checked} onCheckedChange={onCheckedChange} disabled={disabled} className="after:-inset-y-3.5" />
    </div>
  );
}

/** 덜 쓰는 설정을 접어 두는 칸 */
export function SettingFold({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <details className="group/fold border-t">
      <summary className="flex min-h-12 cursor-pointer list-none items-center justify-between text-sm font-semibold [&::-webkit-details-marker]:hidden">
        {title}<ChevronDown aria-hidden className="size-4 text-muted-foreground group-open/fold:rotate-180" />
      </summary>
      <div className="flex flex-col gap-5 pt-1 pb-5">{children}</div>
    </details>
  );
}

/** 화면에 보여 줄 출력량·생각 기본값 (lib/model-output.ts의 characterOutputDefaults) */
export type OutputDefaults = { multiplier: OutputMultiplier; thinking: ThinkingEffort };

/**
 * 기기 단위 채팅 설정 (localStorage). 채팅방 설정 패널과 /settings/chat 에서 함께 쓴다.
 * 출력량·생각은 투킷식(2026-10-30): 고르지 않으면 캐릭터 권장 최대 출력량(recommended)을 따르고, 고르면 이 기기의 모든 대화에 쓴다.
 * part: 대화방에서는 자주 바꾸는 답변 길이·글자 크기(main)만 먼저 보여 주고 나머지(more)는 접어 둔다.
 *   없으면 설정 화면(/settings/chat)이다. 모두 그리고, 긴 설명 대신 지금 고른 값의 설명만 보여 준다.
 * model: 지금 고른 모델 (모르면 값은 대화방에서 본다고 안내한다). 무료 모델은 1배·빠름으로 고정된다.
 */
export function DeviceSettingsFields({
  model,
  recommended,
  part,
}: {
  part?: "main" | "more";
  model?: { id: string; name: string; cost: number; supportsReasoning: boolean };
  /** 이 캐릭터의 권장 출력량·생각 (대화방에서만) */
  recommended?: OutputDefaults;
}) {
  const settings = useChatSettings();
  const freeModel = model?.cost === 0;
  const fallback = recommended ?? { multiplier: DEFAULT_OUTPUT_MULTIPLIER, thinking: DEFAULT_THINKING_EFFORT };
  const multiplier = freeModel ? 1 : (settings.outputMultiplier ?? fallback.multiplier);
  const thinking = freeModel ? "low" : (settings.thinkingEffort ?? fallback.thinking);
  const following = settings.outputMultiplier === undefined && settings.thinkingEffort === undefined;
  const thinkingOn = !model || thinkingSupported(model);
  const page = part === undefined;
  const plus = (price: number) => (price > 0 ? `+${price.toLocaleString()}${POINT_NAME}` : "추가 없음");

  const outputHint = page
    ? settings.outputMultiplier === undefined
      ? "지금은 캐릭터마다 제작자 권장값을 따라요."
      : multiplier < 1
        ? "답변을 짧게 요청해요. 값은 1배와 같아요."
        : multiplier === 1
          ? "모델 값 그대로예요."
          : "정해진 값이 더 붙어요. 모델마다 달라서 대화방 설정과 요금 안내에서 볼 수 있어요."
    : freeModel
      ? "무료 모델은 1배·빠름으로 고정돼요."
      : model
        ? [`버튼의 + 값은 메시지 1회에 더해지는 ${POINT_NAME}이에요. 답변이 고른 길이보다 길어져도 더 받지 않아요.`, lengthNote(model)].filter(Boolean).join(" ")
        : "1배까지는 모델 값 그대로이고, 더 길게 고르면 정해진 값이 붙어요. 값은 모델마다 달라서 대화방 설정과 요금 안내에서 볼 수 있어요.";
  const thinkingHint = page
    ? settings.thinkingEffort === undefined
      ? "지금은 캐릭터마다 제작자 권장값을 따라요."
      : thinking === "low"
        ? "더 붙는 값이 없어요."
        : `지원하는 모델은 모델 값의 ${THINKING_PRICE_PERCENT[thinking]}%가 더해져요. ${THINKING_UNSUPPORTED_NOTE}.`
    : model && !thinkingOn
      ? /^(claude-|openai-gpt-)/.test(model.id)
        ? "Claude / GPT 모델은 생각을 지원하지 않아, 조절해도 적용되지 않고 값도 붙지 않아요"
        : "지금 모델은 생각을 지원하지 않아, 조절해도 적용되지 않고 값도 붙지 않아요"
      : freeModel
        ? "무료 모델은 빠름으로 고정돼요."
        : model
          ? `지금 단계는 ${plus(thinkingPrice(model, thinking))}이에요. 보통 ${plus(thinkingPrice(model, "mid"))}, 깊음 ${plus(thinkingPrice(model, "high"))}이 보낼 때 한 번만 나가요. 베타라 생각 양은 모델마다 달라요.`
          : `${THINKING_UNSUPPORTED_NOTE}. 지원하는 모델은 보통 ${THINKING_PRICE_PERCENT.mid}%, 깊음 ${THINKING_PRICE_PERCENT.high}%가 모델 값에 더해져요.`;

  return (
    <div className="flex flex-col gap-5">
      {part !== "more" && <>
      <SettingRow
        label="답변 길이"
        badge={recommended && following && !freeModel ? "캐릭터 권장값" : undefined}
        hint={outputHint}
      >
        <div className={cn("flex flex-col gap-2 px-1", freeModel && "opacity-60")}>
          {!page && !freeModel && <p className="text-xs text-muted-foreground">1배 미만은 답변을 짧게 요청해요. 값은 1배와 같아요.</p>}
          <StepSlider
            label="답변 길이"
            value={multiplier}
            options={OUTPUT_MULTIPLIERS.map(value => ({
              value, label: multiplierLabel(value),
              note: model && !freeModel && value > 1 ? `+${lengthPrice(model, value).toLocaleString()}` : undefined,
            }))}
            onChange={outputMultiplier => settings.set({ outputMultiplier })}
            disabled={freeModel}
          />
        </div>
      </SettingRow>

      {(recommended || !following) && (
        <div className="-mt-2 flex min-h-11 flex-wrap items-center justify-between gap-x-3 rounded-lg bg-muted/50 px-3 text-xs text-muted-foreground">
          <span>
            {recommended
              ? `캐릭터 권장: ${multiplierLabel(recommended.multiplier)} · ${THINKING_EFFORTS.find((t) => t.value === recommended.thinking)?.label}`
              : "고르지 않으면 캐릭터마다 제작자 권장값을 따라요."}
          </span>
          {!following && (
            <button
              type="button"
              className="min-h-11 font-medium text-primary hover:underline"
              onClick={() => settings.set({ outputMultiplier: undefined, thinkingEffort: undefined })}
            >
              캐릭터 권장값 따르기
            </button>
          )}
        </div>
      )}

      <SettingRow label="글자 크기">
        <Segmented
          label="글자 크기"
          value={settings.textSize}
          options={[
            { value: "sm", label: "작게" },
            { value: "md", label: "보통" },
            { value: "lg", label: "크게" },
          ]}
          onChange={(v) => settings.set({ textSize: v as TextSize })}
        />
      </SettingRow>
      </>}
      {part !== "main" && <>
      <SettingRow label="출력 언어" hint="캐릭터가 답할 언어예요. 화면 언어는 바뀌지 않아요.">
        <Segmented
          label="출력 언어"
          value={settings.language}
          options={OUTPUT_LANGUAGES.map((l) => ({ value: l.value, label: l.label }))}
          onChange={(v) => settings.set({ language: v as OutputLanguage })}
        />
      </SettingRow>

      <SettingRow
        label={
          <span className="flex items-center gap-1.5">
            생각
            <span className="rounded bg-muted px-1 text-xs font-semibold text-muted-foreground">BETA</span>
          </span>
        }
        hint={thinkingHint}
      >
        <Segmented
          label="생각"
          value={thinking}
          disabled={freeModel}
          options={THINKING_EFFORTS.map((t) => ({ value: t.value, label: t.label }))}
          onChange={(v) => isThinkingEffort(v) && settings.set({ thinkingEffort: v })}
        />
      </SettingRow>

      <SettingRow
        label="기억 범위"
        hint={
          page
            ? `최근 메시지 ${settings.memoryLimit}개를 함께 보내요. 그보다 오래된 대화는 메모리북·세부기억으로 기억해요.`
            : freeModel
              ? `답변할 때 함께 보내는 최근 메시지 수예요. 무료 모델은 최근 ${FREE_MEMORY_LIMIT}개까지만 보내고, 그보다 오래된 대화는 메모리북·세부기억으로 기억해요.`
              : "답변할 때 함께 보내는 최근 메시지 수예요. 그보다 오래된 대화는 메모리북·세부기억으로 기억해요."
        }
      >
        <Segmented
          label="기억 범위"
          value={String(settings.memoryLimit)}
          options={MEMORY_LIMITS.map((o) => ({ value: String(o.value), label: o.label.split(" ")[0] }))}
          onChange={(v) => settings.set({ memoryLimit: Number(v) })}
        />
      </SettingRow>

      <SwitchRow
        id="auto-scroll"
        label="답변 중 자동 스크롤"
        hint="답변이 써지는 동안 화면을 아래로 따라가요."
        checked={settings.autoScroll}
        onCheckedChange={(v) => settings.set({ autoScroll: v })}
      />
      </>}
    </div>
  );
}
