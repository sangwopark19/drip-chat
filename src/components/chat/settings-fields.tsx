"use client";

import { Lock } from "lucide-react";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import {
  FREE_MEMORY_LIMIT,
  LENGTH_INCLUDED_CHARS,
  LENGTH_UNIT_CHARS,
  LENGTH_UNIT_RATE,
  MEMORY_LIMITS,
  OUTPUT_LANGUAGES,
  OUTPUT_LEVELS,
  POINT_NAME,
  THINKING_LEVELS,
  type OutputLanguage,
  type OutputLevel,
  type ThinkingLevel,
} from "@/lib/config";
import { lengthUnitCost, maxLengthCharge } from "@/lib/chat/pricing";
import { cn } from "@/lib/utils";
import { useChatSettings, type TextSize } from "./settings-store";

export function SettingRow({
  label,
  hint,
  fixed,
  children,
}: {
  label: string;
  hint?: React.ReactNode;
  /** 제작자 권장 설정으로 고정됨 */
  fixed?: boolean;
  children: React.ReactNode;
}) {
  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-col gap-0.5">
        <div className="flex items-center gap-2">
          <p className="text-sm font-medium">{label}</p>
          {fixed && (
            <span className="flex items-center gap-1 rounded-full bg-primary/10 px-2 py-0.5 text-[10px] font-semibold text-primary">
              <Lock className="size-3" /> 제작자 권장 설정 적용 중
            </span>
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

/**
 * 기기 단위 채팅 설정 (localStorage). 채팅방 설정 패널과 /settings/chat 에서 함께 쓴다.
 * fixed: 제작자 권장 설정이 있으면 그 값으로 고정해 보여 준다.
 */
export function DeviceSettingsFields({
  supportsReasoning = true,
  fixed = {},
  modelCost,
}: {
  supportsReasoning?: boolean;
  fixed?: { outputLevel?: number; thinkingLevel?: string };
  /** 지금 고른 모델의 기본 차감. 답변 길이 추가 차감을 드립으로 보여 준다(모르면 비율로, 0이면 무료 모델) */
  modelCost?: number;
}) {
  const settings = useChatSettings();
  const outputLevel = fixed.outputLevel ?? settings.outputLevel;
  const thinkingLevel = fixed.thinkingLevel ?? settings.thinkingLevel;
  const level = OUTPUT_LEVELS.find((l) => l.value === outputLevel) ?? OUTPUT_LEVELS[1];
  const freeModel = modelCost === 0;
  /** 답변 뒤 실제 본문 길이로 추가 차감을 받는 단계 ('길게'·'아주 길게') */
  const metered = (l: (typeof OUTPUT_LEVELS)[number]) => l.billedChars > LENGTH_INCLUDED_CHARS;
  /** 답변 길이 추가 차감 설명: 모델 가격을 알면 드립, 모르면 모델 가격 대비 비율 */
  const lengthHint = (l: (typeof OUTPUT_LEVELS)[number]) =>
    `본문이 ${LENGTH_INCLUDED_CHARS.toLocaleString()}자를 넘으면 ${LENGTH_UNIT_CHARS}자마다 ` +
    (modelCost === undefined
      ? `모델 가격의 ${LENGTH_UNIT_RATE * 100}%를 답변이 끝난 뒤 실제 글자 수로 받아요(${l.billedChars.toLocaleString()}자까지).`
      : `${lengthUnitCost(modelCost)}${POINT_NAME}, 최대 ${maxLengthCharge(modelCost, l.value)}${POINT_NAME}을 답변이 끝난 뒤 실제 글자 수로 받아요.`);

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
        label="답변 길이"
        fixed={fixed.outputLevel !== undefined}
        hint={
          freeModel
            ? `${level.hint} · 무료 모델은 길이 추가 차감이 없어요.`
            : metered(level)
              ? `${level.hint} · ${lengthHint(level)}`
              : `${level.hint} · 길게 나와도 추가 차감 없음. 분량은 유저노트·캐릭터 설정보다 이 설정을 따라요.`
        }
      >
        <Segmented
          label="답변 길이"
          value={String(outputLevel)}
          disabled={fixed.outputLevel !== undefined}
          options={OUTPUT_LEVELS.map((o) => ({
            value: String(o.value),
            label: (
              <span className="flex flex-col leading-tight">
                {o.label}
                {metered(o) && !freeModel && (
                  <span className="text-[10px] opacity-70">
                    {modelCost === undefined ? "+초과분" : `최대 +${maxLengthCharge(modelCost, o.value)}`}
                  </span>
                )}
              </span>
            ),
          }))}
          onChange={(v) => settings.set({ outputLevel: Number(v) as OutputLevel })}
        />
      </SettingRow>

      <SettingRow
        label="생각(추론) 수준"
        fixed={fixed.thinkingLevel !== undefined}
        hint={supportsReasoning ? "높을수록 느리지만 전개가 치밀해져요." : "지금 모델은 추론 설정을 지원하지 않아요."}
      >
        <Segmented
          label="생각 수준"
          value={thinkingLevel}
          disabled={!supportsReasoning || fixed.thinkingLevel !== undefined}
          options={THINKING_LEVELS.map((o) => ({ value: o.value, label: o.label }))}
          onChange={(v) => settings.set({ thinkingLevel: v as ThinkingLevel })}
        />
      </SettingRow>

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
