"use client";

import { useState } from "react";
import { List, X } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { OUTPUT_MULTIPLIERS, POINT_NAME, THINKING_EFFORTS } from "@/lib/config";
import {
  isThinkingEffort,
  lengthPrice,
  multiplierLabel,
  outputTokenLimit,
  THINKING_UNSUPPORTED_NOTE,
  thinkingPrice,
  thinkingSupported,
} from "@/lib/model-output";
import { DEFAULT_MODEL_CONFIG, type DraftModelConfig } from "@/lib/validation/character";
import { Button } from "./button";
import { Field } from "./field";
import { OptionButton, StepSlider } from "./form-parts";
import { OPTIONS } from "./tap";
import type { EditorModel } from "./types";

/*
 * 권장 최대 출력량 (투킷 recommend_output). 일괄 설정은 모든 모델에 같은 값, 개별 설정은 모델마다 따로 저장한다.
 * 개별 설정에 없는 모델은 일괄 값을 쓴다(lib/model-output.ts의 characterOutputFor).
 */

const MULTIPLIER_OPTIONS = OUTPUT_MULTIPLIERS.map((m) => ({ value: m as number, label: multiplierLabel(m) }));
const THINKING_OPTIONS = THINKING_EFFORTS.map((t) => ({ value: t.value as string, label: t.label }));

const TOKEN_TOOLTIP = `토큰은 AI가 내용을 이해하고 답변을 만들 때 사용하는 처리 단위예요.

생각을 지원하는 모델은 답변을 만들기 위한 '생각 과정'이 토큰 한도에 함께 포함돼요.
(같은 토큰 설정을 사용하더라도, 모델에 따라 실제 출력되는 답변 길이는 달라질 수 있어요)

1배까지는 독자가 내는 값이 같아요. 1배를 넘게 권장하면 독자가 메시지를 보낼 때마다 정해진 ${POINT_NAME}이 더 나가요. 값은 보내기 전에 독자에게 보이고, 답변이 더 길어져도 늘지 않아요.`;
const THINKING_TOOLTIP = "생각을 높이면, AI가 답변을 만들기 전에 더 깊이 고민해요";

const thinkingLabel = (value: string) => THINKING_EFFORTS.find((t) => t.value === value)?.label ?? value;
const priceLabel = (price: number) => (price > 0 ? `독자 1회 +${price.toLocaleString()}${POINT_NAME}` : "추가 값 없음");

function BetaLabel() {
  return (
    <span className="flex items-center gap-1">
      생각
      <span className="rounded-md bg-primary/15 px-1.5 py-px text-xs font-bold tracking-wide text-primary">BETA</span>
    </span>
  );
}

export function OutputConfig({
  value,
  onChange,
  models,
  recommendedModel,
}: {
  value: DraftModelConfig | undefined;
  onChange: (next: DraftModelConfig) => void;
  models: EditorModel[];
  /** 개별 설정에서 처음 고를 모델 (권장 모델) */
  recommendedModel: string | null;
}) {
  const config = value ?? DEFAULT_MODEL_CONFIG;
  const [pickedId, setPickedId] = useState<string | null>(null);
  const [listOpen, setListOpen] = useState(false);

  const picked =
    models.find((m) => m.id === pickedId) ?? models.find((m) => m.id === recommendedModel) ?? models[0] ?? null;
  const own = picked ? config.models.find((m) => m.model === picked.id) : undefined;
  const pickedOutput = picked?.cost === 0 ? 1 : own?.outputLevel ?? config.outputLevel;
  const pickedThinking = own?.thinkingLevel ?? config.thinkingLevel;

  function patch(next: Partial<DraftModelConfig>) {
    onChange({ ...config, ...next });
  }

  function patchPicked(next: { outputLevel?: number; thinkingLevel?: string }) {
    if (!picked) return;
    const entry = {
      model: picked.id,
      outputLevel: next.outputLevel ?? pickedOutput,
      thinkingLevel: next.thinkingLevel ?? pickedThinking,
    };
    const exists = config.models.some((m) => m.model === picked.id);
    patch({ models: exists ? config.models.map((m) => (m.model === picked.id ? entry : m)) : [...config.models, entry] });
  }

  return (
    <Field
      label="권장 최대 출력량"
      info={TOKEN_TOOLTIP}
      description="독자가 직접 고른 값이 우선이에요."
    >
      <div className="grid grid-cols-2 gap-2">
        <OptionButton selected={config.mode === "bulk"} onClick={() => patch({ mode: "bulk" })}>
          일괄 설정
        </OptionButton>
        <OptionButton selected={config.mode === "individual"} onClick={() => patch({ mode: "individual" })}>
          개별 설정
        </OptionButton>
      </div>

      {config.mode === "bulk" ? (
        <div className="mt-2 flex flex-col gap-6 rounded-2xl border border-border bg-card/60 p-4">
          <Field label="출력량 조절">
            <StepSlider
              options={MULTIPLIER_OPTIONS}
              value={config.outputLevel}
              onChange={(outputLevel) => patch({ outputLevel })}
              label="출력량"
            />
            {config.outputLevel > 1 && (
              <p className="text-xs leading-relaxed text-muted-foreground">독자가 보낼 때마다 모델마다 정해진 값이 더해져요.</p>
            )}
          </Field>
          <Field label={<BetaLabel />} info={THINKING_TOOLTIP} description={THINKING_UNSUPPORTED_NOTE}>
            <StepSlider
              options={THINKING_OPTIONS}
              value={config.thinkingLevel}
              onChange={(thinkingLevel) => patch({ thinkingLevel })}
              label="생각"
            />
          </Field>
        </div>
      ) : (
        <div className="mt-2 flex flex-col gap-6 rounded-2xl border border-border bg-card/60 p-4">
          <div className="flex flex-col gap-2 sm:flex-row">
            <Select value={picked?.id ?? ""} onValueChange={setPickedId} disabled={!models.length}>
              <SelectTrigger aria-label="모델 선택" className="w-full min-w-0 data-[size=default]:h-11 sm:flex-1">
                <SelectValue placeholder="모델 선택" />
              </SelectTrigger>
              <SelectContent className={OPTIONS} position="popper">
                {models.map((m) => (
                  <SelectItem key={m.id} value={m.id}>
                    {m.name}
                    {config.models.some((s) => s.model === m.id) && <span className="text-xs text-primary">개별 설정</span>}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Button type="button" variant="outline" onClick={() => setListOpen(true)} className="h-11 shrink-0">
              <List /> 모델별 설정 보기
            </Button>
          </div>

          {picked ? (
            <>
              <Field
                label={`출력량 조절 (예상 ${outputTokenLimit(picked.id, pickedOutput).toLocaleString()} 토큰)`}
                action={<span className="shrink-0 text-xs text-muted-foreground">{picked.cost === 0 ? "무료 모델은 1배 고정" : priceLabel(lengthPrice(picked, pickedOutput))}</span>}
              >
                <StepSlider
                  options={MULTIPLIER_OPTIONS}
                  value={pickedOutput}
                  disabled={picked.cost === 0}
                  onChange={(outputLevel) => patchPicked({ outputLevel })}
                  label={`${picked.name} 출력량`}
                />
              </Field>
              {thinkingSupported(picked) ? (
                <Field
                  label={<BetaLabel />}
                  info={THINKING_TOOLTIP}
                  action={<span className="shrink-0 text-xs text-muted-foreground">{priceLabel(isThinkingEffort(pickedThinking) ? thinkingPrice(picked, pickedThinking) : 0)}</span>}
                >
                  <StepSlider
                    options={THINKING_OPTIONS}
                    value={pickedThinking}
                    onChange={(thinkingLevel) => patchPicked({ thinkingLevel })}
                    label={`${picked.name} 생각`}
                  />
                </Field>
              ) : (
                <p className="text-xs text-muted-foreground">이 모델은 생각을 지원하지 않아요</p>
              )}
            </>
          ) : (
            <p className="text-xs text-muted-foreground">고를 수 있는 모델이 없어요</p>
          )}
        </div>
      )}

      <Dialog open={listOpen} onOpenChange={setListOpen}>
        <DialogContent className="max-h-[80dvh] overflow-y-auto sm:max-w-sm">
          <DialogHeader>
            <DialogTitle>모델별 설정</DialogTitle>
            <DialogDescription>개별 설정에 없는 모델은 일괄 설정 값을 써요.</DialogDescription>
          </DialogHeader>
          {config.models.length === 0 ? (
            <p className="py-8 text-center text-sm text-muted-foreground">개별 설정한 모델이 없어요</p>
          ) : (
            <ul className="flex flex-col gap-2">
              {config.models.map((s) => {
                const model = models.find((m) => m.id === s.model);
                return (
                  <li key={s.model} className="flex items-center gap-2 rounded-xl border border-border px-3 py-2.5">
                    <button
                      type="button"
                      onClick={() => {
                        setPickedId(s.model);
                        setListOpen(false);
                      }}
                      className="flex min-h-11 min-w-0 flex-1 flex-col justify-center text-left"
                    >
                      <span className="truncate text-sm font-medium">{model?.name ?? s.model}</span>
                      <span className="text-xs text-muted-foreground">
                        출력량 ({multiplierLabel(s.outputLevel)}) / 생각 ({thinkingLabel(s.thinkingLevel)})
                      </span>
                    </button>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon-sm"
                      onClick={() => patch({ models: config.models.filter((m) => m.model !== s.model) })}
                      aria-label={`${model?.name ?? s.model} 개별 설정 지우기`}
                      className="text-muted-foreground hover:text-destructive"
                    >
                      <X />
                    </Button>
                  </li>
                );
              })}
            </ul>
          )}
        </DialogContent>
      </Dialog>
    </Field>
  );
}
