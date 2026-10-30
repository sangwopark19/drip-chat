"use client";

import { Label } from "@/components/ui/label";
import { Slider } from "@/components/ui/slider";
import { Switch } from "@/components/ui/switch";
import { replyExtraMax } from "@/lib/chat/pricing";
import {
  DEFAULT_OUTPUT_MULTIPLIER,
  DEFAULT_THINKING_EFFORT,
  FREE_MEMORY_LIMIT,
  MEMORY_LIMITS,
  OUTPUT_LANGUAGES,
  OUTPUT_MULTIPLIERS,
  OUTPUT_TOKEN_RATE,
  OUTPUT_TOKEN_UNIT,
  POINT_NAME,
  THINKING_BASE_TOKENS,
  THINKING_EFFORTS,
  THINKING_TOKEN_RATE,
  type OutputLanguage,
  type OutputMultiplier,
  type ThinkingEffort,
} from "@/lib/config";
import {
  isThinkingEffort,
  multiplierLabel,
  outputBaseTokens,
  outputTokenLimit,
  outputTokenPrice,
  THINKING_UNSUPPORTED_NOTE,
  thinkingSupported,
  thinkingTokenPrice,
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
            <span className="flex items-center gap-1 rounded-full bg-primary/10 px-2 py-0.5 text-[10px] font-semibold text-primary">{badge}</span>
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
            "rounded-md px-1.5 py-1.5 text-xs font-medium text-muted-foreground transition disabled:cursor-not-allowed",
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
    <div className="flex items-start justify-between gap-4">
      <div className="flex flex-col gap-0.5">
        <Label htmlFor={id} className="text-sm font-medium">
          {label}
        </Label>
        {hint && <p className="text-xs leading-relaxed text-muted-foreground">{hint}</p>}
      </div>
      <Switch id={id} checked={checked} onCheckedChange={onCheckedChange} disabled={disabled} className="mt-0.5" />
    </div>
  );
}

/** 화면에 보여 줄 출력량·생각 기본값 (lib/model-output.ts의 characterOutputDefaults) */
export type OutputDefaults = { multiplier: OutputMultiplier; thinking: ThinkingEffort };

/**
 * 기기 단위 채팅 설정 (localStorage). 채팅방 설정 패널과 /settings/chat 에서 함께 쓴다.
 * 출력량·생각은 투킷식(2026-10-30): 고르지 않으면 캐릭터 권장 최대 출력량(recommended)을 따르고, 고르면 이 기기의 모든 대화에 쓴다.
 * model: 지금 고른 모델 (모르면 비율로 안내한다). 무료 모델은 1x·빠름으로 고정된다.
 */
export function DeviceSettingsFields({
  model,
  recommended,
}: {
  model?: { id: string; cost: number; supportsReasoning: boolean };
  /** 이 캐릭터의 권장 출력량·생각 (대화방에서만) */
  recommended?: OutputDefaults;
}) {
  const settings = useChatSettings();
  const freeModel = model?.cost === 0;
  const fallback = recommended ?? { multiplier: DEFAULT_OUTPUT_MULTIPLIER, thinking: DEFAULT_THINKING_EFFORT };
  const multiplier = freeModel ? 1 : (settings.outputMultiplier ?? fallback.multiplier);
  const thinking = freeModel ? "low" : (settings.thinkingEffort ?? fallback.thinking);
  const following = settings.outputMultiplier === undefined && settings.thinkingEffort === undefined;
  const max = model ? replyExtraMax(model, multiplier, thinking) : null;
  const thinkingOn = !model || thinkingSupported(model);
  const unitLabel = `${OUTPUT_TOKEN_UNIT} 토큰 구간당`;

  const outputHint = freeModel
    ? "무료 모델은 1x·빠름으로 고정돼요. 출력·생각 추가 차감이 없어요."
    : model
      ? `${unitLabel} ${outputTokenPrice(model.cost)}${POINT_NAME} · 기본 ${outputBaseTokens(model.id).toLocaleString()} 토큰을 넘친 출력만 답변이 끝난 뒤 실제 토큰 수로 받아요${max?.output ? ` (최대 +${max.output.toLocaleString()}${POINT_NAME})` : ""}.`
      : `모델 기본 출력(Gemini 1,300 · 그 밖 1,500 토큰) × 배수까지 답해요. 기본을 넘친 ${unitLabel} 모델 가격의 ${Math.round(OUTPUT_TOKEN_RATE * 100)}%를 답변이 끝난 뒤 받아요.`;
  const thinkingHint =
    model && !thinkingOn
      ? /^(claude-|openai-gpt-)/.test(model.id)
        ? "Claude / GPT 모델은 생각을 지원하지 않아, 조절해도 적용되지 않아요"
        : "지금 모델은 생각을 지원하지 않아, 조절해도 적용되지 않아요"
      : freeModel
        ? "무료 모델은 빠름으로 고정돼요."
        : model
          ? `보통·깊음은 생각 ${THINKING_BASE_TOKENS} 토큰을 넘친 ${unitLabel} ${thinkingTokenPrice(model)}${POINT_NAME}을 답변이 끝난 뒤 받아요${max?.thinking ? ` (최대 +${max.thinking.toLocaleString()}${POINT_NAME})` : ""}. 베타라 생각 양은 모델마다 달라요.`
          : `${THINKING_UNSUPPORTED_NOTE}. 보통·깊음은 생각 ${THINKING_BASE_TOKENS} 토큰을 넘친 ${unitLabel} 모델 가격의 ${Math.round(THINKING_TOKEN_RATE * 100)}%를 받아요.`;

  return (
    <div className="flex flex-col gap-5">
      <SettingRow label="출력 언어" hint="캐릭터가 답할 언어예요. 화면 언어는 바뀌지 않아요.">
        <Segmented
          label="출력 언어"
          value={settings.language}
          options={OUTPUT_LANGUAGES.map((l) => ({ value: l.value, label: l.label }))}
          onChange={(v) => settings.set({ language: v as OutputLanguage })}
        />
      </SettingRow>

      <SettingRow
        label={`출력량 조절${model ? ` (예상 ${outputTokenLimit(model.id, multiplier).toLocaleString()} 토큰)` : ""}`}
        badge={recommended && following && !freeModel ? "캐릭터 권장값" : undefined}
        hint={outputHint}
      >
        <div className={cn("flex flex-col gap-2 px-1", freeModel && "opacity-60")}>
          <Slider
            aria-label="출력량 배수"
            min={0}
            max={OUTPUT_MULTIPLIERS.length - 1}
            step={1}
            value={[Math.max(0, OUTPUT_MULTIPLIERS.indexOf(multiplier))]}
            disabled={freeModel}
            onValueChange={([index]) => settings.set({ outputMultiplier: OUTPUT_MULTIPLIERS[index] ?? DEFAULT_OUTPUT_MULTIPLIER })}
          />
          <div className="flex justify-between text-[11px] tabular-nums text-muted-foreground">
            {OUTPUT_MULTIPLIERS.map((m) => (
              <button
                key={m}
                type="button"
                disabled={freeModel}
                aria-label={`출력량 ${multiplierLabel(m)}`}
                aria-pressed={m === multiplier}
                onClick={() => settings.set({ outputMultiplier: m })}
                className={cn("rounded px-1 disabled:cursor-not-allowed", m === multiplier && "font-semibold text-foreground")}
              >
                {multiplierLabel(m)}
              </button>
            ))}
          </div>
        </div>
      </SettingRow>

      <SettingRow
        label={
          <span className="flex items-center gap-1.5">
            생각
            <span className="rounded bg-muted px-1 text-[10px] font-semibold text-muted-foreground">BETA</span>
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

      {(recommended || !following) && (
        <div className="-mt-2 flex flex-wrap items-center justify-between gap-2 rounded-lg bg-muted/50 px-3 py-2 text-xs text-muted-foreground">
          <span>
            {recommended
              ? `캐릭터 권장: ${multiplierLabel(recommended.multiplier)} · ${THINKING_EFFORTS.find((t) => t.value === recommended.thinking)?.label}`
              : "고르지 않으면 캐릭터마다 제작자 권장값을 따라요."}
          </span>
          {!following && (
            <button
              type="button"
              className="font-medium text-primary hover:underline"
              onClick={() => settings.set({ outputMultiplier: undefined, thinkingEffort: undefined })}
            >
              캐릭터 권장값 따르기
            </button>
          )}
        </div>
      )}

      <SettingRow
        label="기억 범위"
        hint={
          freeModel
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

      <SwitchRow
        id="auto-scroll"
        label="답변 중 자동 스크롤"
        hint="답변이 써지는 동안 화면을 아래로 따라가요."
        checked={settings.autoScroll}
        onCheckedChange={(v) => settings.set({ autoScroll: v })}
      />
    </div>
  );
}
