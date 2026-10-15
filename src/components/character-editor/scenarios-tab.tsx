"use client";

import { useState } from "react";
import { Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { SCENARIOS_MAX } from "@/lib/config";
import { DRAFT_LIMITS, emptyScenario, type DraftScenario } from "@/lib/validation/character";
import { cn } from "@/lib/utils";
import { AiGenerateButton } from "./ai-generate-button";
import { ConfirmDialog } from "./confirm-dialog";
import { Field, Section } from "./field";
import type { TabProps } from "./types";

export function ScenariosTab({
  draft,
  update,
  selected,
  onSelect,
}: TabProps & { selected: number; onSelect: (index: number) => void }) {
  const [confirmDelete, setConfirmDelete] = useState(false);
  const index = Math.min(selected, draft.scenarios.length - 1);
  const scenario = draft.scenarios[index];

  function patchScenario(patch: Partial<DraftScenario>) {
    update((d) => ({ scenarios: d.scenarios.map((s, i) => (i === index ? { ...s, ...patch } : s)) }));
  }

  function addScenario() {
    if (draft.scenarios.length >= SCENARIOS_MAX) return;
    update((d) => ({ scenarios: [...d.scenarios, emptyScenario()] }));
    onSelect(draft.scenarios.length);
  }

  function removeScenario() {
    update((d) => ({ scenarios: d.scenarios.filter((_, i) => i !== index) }));
    onSelect(Math.max(0, index - 1));
  }

  function setSuggestion(i: number, value: string) {
    const next = Array.from({ length: DRAFT_LIMITS.replySuggestions }, (_, k) => scenario.replySuggestions[k] ?? "");
    next[i] = value;
    // 뒤쪽 빈 칸은 저장하지 않는다.
    while (next.length && !next[next.length - 1]) next.pop();
    patchScenario({ replySuggestions: next });
  }

  if (!scenario) {
    return (
      <Section title="시작 상황">
        <Button type="button" variant="outline" onClick={() => update({ scenarios: [emptyScenario()] })}>
          <Plus /> 시작 상황 만들기
        </Button>
      </Section>
    );
  }

  return (
    <div className="flex flex-col gap-4">
      <Section
        title="시작 상황"
        description="대화가 어떤 장면에서 시작될지 정해요. 여러 개를 만들면 사용자가 대화를 시작할 때 고를 수 있어요."
        action={
          <span className="shrink-0 text-xs tabular-nums text-muted-foreground">
            {draft.scenarios.length} / {SCENARIOS_MAX}
          </span>
        }
      >
        <div className="flex flex-wrap gap-2">
          {draft.scenarios.map((s, i) => (
            <button
              key={s.id}
              type="button"
              onClick={() => onSelect(i)}
              className={cn(
                "flex h-9 max-w-52 items-center gap-1.5 rounded-full border px-3.5 text-sm transition-colors",
                i === index
                  ? "border-primary bg-primary/15 font-semibold text-foreground"
                  : "border-border text-muted-foreground hover:bg-accent hover:text-foreground",
              )}
            >
              <span className="tabular-nums">{i + 1}</span>
              <span className="truncate">{s.title.trim() || "제목 없음"}</span>
            </button>
          ))}
          {draft.scenarios.length < SCENARIOS_MAX && (
            <Button type="button" variant="ghost" onClick={addScenario} className="h-9 rounded-full">
              <Plus /> 추가
            </Button>
          )}
        </div>
      </Section>

      <Section
        title={`시작 상황 ${index + 1}`}
        action={
          <div className="flex shrink-0 items-center gap-1.5">
            <AiGenerateButton
              kind="scenario"
              draft={draft}
              scenarioIndex={index}
              overwrite={Boolean(scenario.situation.trim() || scenario.firstMessage.trim())}
              onResult={({ scenario: generated }) => {
                if (generated) patchScenario(generated);
              }}
            >
              AI로 시작 상황 만들기
            </AiGenerateButton>
            {draft.scenarios.length > 1 && (
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                onClick={() => setConfirmDelete(true)}
                aria-label="시작 상황 삭제"
                className="text-muted-foreground hover:text-destructive"
              >
                <Trash2 />
              </Button>
            )}
          </div>
        }
      >
        <Field label="제목" htmlFor="scenario-title" count={scenario.title.length} max={DRAFT_LIMITS.scenarioTitle}>
          <Input
            id="scenario-title"
            value={scenario.title}
            maxLength={DRAFT_LIMITS.scenarioTitle}
            onChange={(e) => patchScenario({ title: e.target.value })}
            placeholder="예: 비 오는 날의 서점"
            className="h-10"
          />
        </Field>
        <Field
          label="첫 상황"
          htmlFor="scenario-situation"
          count={scenario.situation.length}
          max={DRAFT_LIMITS.situation}
          hint="대화가 시작되는 장면을 지문으로 써 주세요. 채팅방 맨 처음에 보여요."
        >
          <Textarea
            id="scenario-situation"
            value={scenario.situation}
            maxLength={DRAFT_LIMITS.situation}
            onChange={(e) => patchScenario({ situation: e.target.value })}
            placeholder="예: 갑자기 쏟아진 소나기를 피해 {{user}}는 골목 끝 작은 서점으로 들어선다."
            className="min-h-28"
          />
        </Field>
        <Field
          label="첫 대사"
          htmlFor="scenario-first-message"
          required
          count={scenario.firstMessage.length}
          max={DRAFT_LIMITS.firstMessage}
          hint={
            <>
              캐릭터가 처음 건네는 말이에요. <span className="text-foreground/80">*행동 묘사*</span>와{" "}
              <span className="text-foreground/80">&quot;대사&quot;</span>로 나눠 쓰면 채팅에서 구분돼 보여요.
            </>
          }
        >
          <Textarea
            id="scenario-first-message"
            value={scenario.firstMessage}
            maxLength={DRAFT_LIMITS.firstMessage}
            onChange={(e) => patchScenario({ firstMessage: e.target.value })}
            placeholder={'예: *수건을 말없이 내밀며* "…한동안 그칠 것 같지 않은데. 차라도 한 잔 할래?"'}
            className="min-h-28"
          />
        </Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="날짜" htmlFor="scenario-date" hint="채팅 상단에 표시돼요.">
            <Input
              id="scenario-date"
              value={scenario.date}
              maxLength={DRAFT_LIMITS.scenarioMeta}
              onChange={(e) => patchScenario({ date: e.target.value })}
              placeholder="예: 6월 12일 오후 5시"
              className="h-10"
            />
          </Field>
          <Field label="장소" htmlFor="scenario-location">
            <Input
              id="scenario-location"
              value={scenario.location}
              maxLength={DRAFT_LIMITS.scenarioMeta}
              onChange={(e) => patchScenario({ location: e.target.value })}
              placeholder="예: 골목 끝 서점"
              className="h-10"
            />
          </Field>
        </div>
        <Field
          label="플레이 가이드"
          htmlFor="scenario-guide"
          count={scenario.playGuide.length}
          max={DRAFT_LIMITS.playGuide}
          hint="사용자에게만 보이는 안내예요. 어떻게 대화를 이어 가면 좋을지 알려 주세요. AI에게는 전달되지 않아요."
        >
          <Textarea
            id="scenario-guide"
            value={scenario.playGuide}
            maxLength={DRAFT_LIMITS.playGuide}
            onChange={(e) => patchScenario({ playGuide: e.target.value })}
            placeholder="예: 서점에 자주 들르며 조금씩 가까워져 보세요. 책 이야기를 꺼내면 반응이 달라져요."
            className="min-h-20"
          />
        </Field>
        <Field label="추천 답변" hint={`첫 대사 아래에 눌러서 보낼 수 있는 답변으로 보여요. 최대 ${DRAFT_LIMITS.replySuggestions}개.`}>
          <div className="flex flex-col gap-2">
            {Array.from({ length: DRAFT_LIMITS.replySuggestions }, (_, i) => (
              <Input
                key={i}
                value={scenario.replySuggestions[i] ?? ""}
                maxLength={DRAFT_LIMITS.replySuggestion}
                onChange={(e) => setSuggestion(i, e.target.value)}
                placeholder={`추천 답변 ${i + 1}`}
                aria-label={`추천 답변 ${i + 1}`}
                className="h-10"
              />
            ))}
          </div>
        </Field>
      </Section>

      <ConfirmDialog
        open={confirmDelete}
        onOpenChange={setConfirmDelete}
        title="이 시작 상황을 삭제할까요?"
        description="입력한 내용이 모두 사라져요."
        confirmLabel="삭제"
        destructive
        onConfirm={removeScenario}
      />
    </div>
  );
}
