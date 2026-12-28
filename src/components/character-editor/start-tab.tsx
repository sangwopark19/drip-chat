"use client";

import { useRef, useState } from "react";
import { ChevronDown, Plus, X } from "lucide-react";
import { PERSONA_DESCRIPTION_MAX, PERSONA_NAME_MAX } from "@/components/me/limits";
import { Button } from "@/components/ui/button";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { SCENARIOS_MAX } from "@/lib/config";
import { cn } from "@/lib/utils";
import { DEFAULT_SCENARIO_TITLE, DRAFT_LIMITS, emptyScenario, type DraftScenario } from "@/lib/validation/character";
import { AiGenerateButton } from "./ai-generate-button";
import { ConfirmDialog } from "./confirm-dialog";
import { BoxedTextarea, boxedInputClass, Field, InputBox } from "./field";
import type { ReplyContent } from "@/components/chat/reply-content";
import { OpeningDialog, type OpeningFields } from "./opening-dialog";
import { SceneAssetButton, SceneAssetNotice } from "./scene-asset";
import { FollowUp } from "./scene-follow-up";
import { ScenarioCastField } from "./scenario-cast-field";
import { ScenarioStartFields } from "./scenario-start-fields";
import { hasProblem, type TabProps } from "./types";

/*
 * 4. 시작 상황 (투킷 제작 화면 2-4). 기본 설정 1개 + 추가 설정 2개까지.
 * 고른 칩(active)은 셸이 들고 있고, 채팅 테스트도 그 시작 설정으로 대화한다.
 */

const SITUATION_PLACEHOLDER =
  "서버 이슈로 새벽까지 코딩하다 잠든 라비. 모니터엔 아직도 서버 로그와 깜빡이는 커서. 책상 위엔 휘핑 잔뜩 얹힌 초코라떼 반 잔. 볼에는 어김없이 붙어 있는 밴드. 의자에 기대어 고개를 살짝 젖힌 채, 무심하게 잠들어 있다.";
const FIRST_MESSAGE_PLACEHOLDER = '"서버 패치…… 하느라 좀 늦었습니다."';
const PLAY_GUIDE_PLACEHOLDER = "ex) 은서는 단골에게만 태도가 달라져요. 매일 같은 시간에 방문해 보세요.";

/** 칩 이름: 기본 설정은 그 항목의 이름, 추가 설정은 순번 */
function chipLabel(scenario: DraftScenario, index: number) {
  return index === 0 ? scenario.title.trim() || DEFAULT_SCENARIO_TITLE : `추가 설정 ${index}`;
}

export function StartTab({
  draft,
  update,
  problems,
  active,
  onActiveChange,
  reply,
}: TabProps & { reply?: typeof ReplyContent; active: number; onActiveChange: (index: number) => void }) {
  const situationRef = useRef<HTMLTextAreaElement>(null);
  const firstMessageRef = useRef<HTMLTextAreaElement>(null);
  const [pasting, setPasting] = useState(false);
  const [undo, setUndo] = useState<{ id: string; before: OpeningFields; after: OpeningFields } | null>(null);
  const [deleteIndex, setDeleteIndex] = useState<number | null>(null);
  const [advancedOpen, setAdvancedOpen] = useState(() =>
    draft.scenarios.some((s) => s.playGuide.trim() || s.replySuggestions.some((r) => r.trim())),
  );
  const index = Math.min(Math.max(active, 0), Math.max(draft.scenarios.length - 1, 0));
  const scenario = draft.scenarios[index];
  const canAdd = draft.scenarios.length < SCENARIOS_MAX;

  function patchScenario(id: string, patch: Partial<DraftScenario>) {
    update((d) => ({ scenarios: d.scenarios.map((s) => (s.id === id ? { ...s, ...patch } : s)) }));
  }

  function addScenario() {
    if (!canAdd) return;
    update((d) => (d.scenarios.length >= SCENARIOS_MAX ? {} : { scenarios: [...d.scenarios, emptyScenario()] }));
    onActiveChange(draft.scenarios.length);
  }

  function removeScenario(target: number) {
    if (target <= 0) return;
    update((d) => ({ scenarios: d.scenarios.filter((_, i) => i !== target) }));
    if (target <= index) onActiveChange(Math.max(0, index - 1));
  }

  function setSuggestion(slot: number, value: string) {
    if (!scenario) return;
    const next = Array.from({ length: DRAFT_LIMITS.replySuggestions }, (_, k) => scenario.replySuggestions[k] ?? "");
    next[slot] = value;
    patchScenario(scenario.id, { replySuggestions: next });
  }

  if (!scenario) {
    return (
      <div className="flex flex-col items-start gap-3">
        <p className="text-sm text-muted-foreground">시작 설정이 없어요.</p>
        <Button type="button" variant="outline" onClick={() => update({ scenarios: [emptyScenario(DEFAULT_SCENARIO_TITLE)] })}>
          <Plus /> 기본 설정 만들기
        </Button>
      </div>
    );
  }

  const scenarioId = scenario.id;
  const recommendations = scenario.recommendedPersonas ?? [];
  const titleInvalid = hasProblem(problems, "scenarioTitle", index);
  const situationInvalid = scenario.situation.length > DRAFT_LIMITS.situation || hasProblem(problems, "situation", index);
  const firstMessageInvalid = scenario.firstMessage.length > DRAFT_LIMITS.firstMessage || hasProblem(problems, "firstMessage", index);

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap gap-2" role="group" aria-label="시작 설정 목록" data-track-mask>
        {draft.scenarios.map((s, i) => {
          const selected = i === index;
          const invalid = s.situation.length > DRAFT_LIMITS.situation || s.firstMessage.length > DRAFT_LIMITS.firstMessage || problems.some((p) => p.tab === "start" && p.index === i);
          return (
            <div
              key={s.id}
              className={cn(
                "flex h-9 max-w-full items-center rounded-full border text-sm transition-colors",
                selected
                  ? "border-primary bg-primary/15 font-semibold text-foreground"
                  : "border-border text-muted-foreground hover:bg-accent hover:text-foreground",
                invalid && !selected && "border-destructive/70",
              )}
            >
              <button
                type="button"
                aria-pressed={selected}
                onClick={() => onActiveChange(i)}
                className={cn("flex h-full min-w-0 items-center gap-1.5 rounded-full pl-3.5", i === 0 ? "pr-3.5" : "pr-1")}
              >
                {i === 0 && (
                  <span className="shrink-0 rounded-md bg-primary px-1.5 py-px text-[10px] font-bold text-primary-foreground">기본</span>
                )}
                <span className="max-w-40 truncate">{chipLabel(s, i)}</span>
              </button>
              {i > 0 && (
                <button
                  type="button"
                  onClick={() => setDeleteIndex(i)}
                  aria-label={`추가 설정 ${i} 삭제`}
                  className="mr-1.5 flex size-6 shrink-0 items-center justify-center rounded-full text-muted-foreground hover:bg-accent hover:text-foreground"
                >
                  <X className="size-3.5" />
                </button>
              )}
            </div>
          );
        })}
        {canAdd && (
          <button
            type="button"
            onClick={addScenario}
            className="flex h-9 items-center gap-1 rounded-full border border-dashed border-border px-3.5 text-sm text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
          >
            설정 추가 <Plus className="size-3.5" />
          </button>
        )}
      </div>

      <Field label="시작 설정" htmlFor="scenario-title" required>
        <InputBox count={scenario.title.length} max={DRAFT_LIMITS.scenarioTitleInput} invalid={titleInvalid}>
          <input
            id="scenario-title"
            value={scenario.title}
            maxLength={DRAFT_LIMITS.scenarioTitleInput}
            onChange={(e) => patchScenario(scenarioId, { title: e.target.value })}
            placeholder="시작 설정의 이름을 입력해 주세요"
            aria-invalid={titleInvalid || undefined}
            className={boxedInputClass()}
          />
        </InputBox>
      </Field>

      <ScenarioStartFields scenario={scenario} onChange={(patch) => patchScenario(scenarioId, patch)} />

      <div className="flex flex-col gap-5 rounded-2xl border border-border bg-card/60 p-4">
        <div className="flex flex-wrap gap-2">
          <Button type="button" variant="outline" id="transfer-opening" onClick={() => setPasting(true)}>전문 붙여넣기</Button>
          {undo?.id === scenario.id && undo.after.situation === scenario.situation && undo.after.firstMessage === scenario.firstMessage &&
            undo.after.firstSpeakerId === scenario.firstSpeakerId && undo.after.castIds === scenario.castIds && (
            <Button type="button" variant="ghost" onClick={() => { patchScenario(scenarioId, undo.before); setUndo(null); }}>적용 되돌리기</Button>
          )}
        </div>
        {pasting && <OpeningDialog reply={reply} key={scenario.id} draft={draft} scenario={scenario} onClose={() => setPasting(false)}
          onApply={after => {
            const { situation, firstMessage, firstSpeakerId, castIds } = scenario;
            setUndo({ id: scenarioId, before: { situation, firstMessage, firstSpeakerId, castIds }, after });
            patchScenario(scenarioId, after);
            setPasting(false);
          }} />}
        <Field
          label="첫 상황"
          action={<SceneAssetButton label="첫 상황" field={situationRef} images={draft.images}
            onChange={situation => patchScenario(scenarioId, { situation })} />}
          htmlFor="scenario-situation"
          required
          description={'대사는 @이름@ "어서 와."처럼 적으면 상세와 대화방에 화자가 표시돼요.'}
          hint="배경과 장면을 적어 주세요. 마지막 말풍선은 첫 대사에 적어요."
        >
          <InputBox count={scenario.situation.length} max={DRAFT_LIMITS.situation} invalid={situationInvalid}>
            <BoxedTextarea
              ref={situationRef}
              id="scenario-situation"
              value={scenario.situation}
              onChange={(e) => patchScenario(scenarioId, { situation: e.target.value })}
              placeholder={SITUATION_PLACEHOLDER}
              aria-invalid={situationInvalid || undefined}
              className="max-h-80 min-h-32"
            />
          </InputBox>
          <SceneAssetNotice value={scenario.situation} images={draft.images} />
        </Field>
        <Field
          label="첫 대사"
          action={<SceneAssetButton label="첫 대사" field={firstMessageRef} images={draft.images}
            onChange={firstMessage => patchScenario(scenarioId, { firstMessage })} />}
          htmlFor="scenario-first-message"
          required
          description="첫 대사 화자가 말해요. 다른 인물이 말할 때는 그 대사 앞에 @이름@을 붙여 주세요."
        >
          <InputBox count={scenario.firstMessage.length} max={DRAFT_LIMITS.firstMessage} invalid={firstMessageInvalid}>
            <BoxedTextarea
              ref={firstMessageRef}
              id="scenario-first-message"
              value={scenario.firstMessage}
              onChange={(e) => patchScenario(scenarioId, { firstMessage: e.target.value })}
              placeholder={FIRST_MESSAGE_PLACEHOLDER}
              aria-invalid={firstMessageInvalid || undefined}
              className="max-h-60"
            />
          </InputBox>
          <SceneAssetNotice value={scenario.firstMessage} images={draft.images} />
        </Field>
        <div className="flex justify-end">
          <AiGenerateButton
            kind="scenario"
            overwrite={Boolean(scenario.situation.trim() || scenario.firstMessage.trim())}
            draft={draft}
            scenarioIndex={index}
            successMessage="첫 상황과 첫 대사를 자동 생성했어요"
            // 기다리는 사이 다른 칩으로 옮겨도 요청한 시작 설정에 넣도록 ID로 적용한다.
            onResult={({ situation, firstMessage }) =>
              patchScenario(scenarioId, {
                ...(situation ? { situation } : {}),
                ...(firstMessage ? { firstMessage } : {}),
              })
            }
          />
        </div>
      </div>

      <ScenarioCastField draft={draft} scenario={scenario} onChange={(patch) => patchScenario(scenarioId, patch)} />

      <section className="space-y-3 rounded-2xl border bg-card p-4" data-track-mask>
        <div className="flex items-center justify-between gap-2">
          <h3 id="scenario-personas" tabIndex={-1} className="text-sm font-semibold">추천 페르소나 · {recommendations.length}/{DRAFT_LIMITS.recommendedPersonas}</h3>
          <Button type="button" size="sm" variant="outline" disabled={recommendations.length >= DRAFT_LIMITS.recommendedPersonas}
            onClick={() => patchScenario(scenarioId, { recommendedPersonas: [...recommendations, { name: "", description: "" }] })}>
            <Plus /> 추가
          </Button>
        </div>
        <p className="text-xs leading-relaxed text-muted-foreground">선택 사항이에요. 이름과 설정은 작품 상세에 공개되며 심사에 포함돼요. 독자가 복사하거나 수정해 새 대화를 시작할 수 있어요.</p>
        {recommendations.map((p, i) => {
          const change = (value: Partial<typeof p>) => patchScenario(scenarioId, { recommendedPersonas: recommendations.map((row, n) => i === n ? { ...row, ...value } : row) });
          return (
            <div className="space-y-2 border-t pt-3" key={i}>
              <div className="flex items-center gap-2">
                <input aria-label={`추천 페르소나 ${i + 1} 이름`} className="h-10 min-w-0 flex-1 rounded-lg border px-3 text-sm" value={p.name}
                  maxLength={PERSONA_NAME_MAX} placeholder="이름 (카드 제목)" onChange={e => change({ name: e.target.value })} />
                <Button size="icon" type="button" variant="ghost" aria-label={`추천 페르소나 ${i + 1} 삭제`}
                  onClick={() => patchScenario(scenarioId, { recommendedPersonas: recommendations.filter((_, n) => i !== n) })}><X /></Button>
              </div>
              <InputBox count={p.description.length} max={PERSONA_DESCRIPTION_MAX} invalid={hasProblem(problems, "recommendedPersonas", index) && (!p.name.trim() || !p.description.trim())}>
                <BoxedTextarea aria-label={`추천 페르소나 ${i + 1} 설정`} maxLength={PERSONA_DESCRIPTION_MAX} value={p.description}
                  placeholder="독자가 맡을 역할이나 관계를 적어 주세요" onChange={e => change({ description: e.target.value })} />
              </InputBox>
            </div>
          );
        })}
      </section>

      <Collapsible open={advancedOpen} onOpenChange={setAdvancedOpen} className="rounded-2xl border border-border bg-card/60">
        <CollapsibleTrigger className="flex w-full items-center justify-between gap-3 px-4 py-3.5 text-left">
          <span className="flex min-w-0 flex-col gap-0.5">
            <span className="text-[15px] font-semibold">독자의 역할과 첫 선택</span>
            <span className="text-xs text-muted-foreground">플레이 가이드와 첫 답변을 적고 선택에 맞는 후속 장면을 연결하세요.</span>
          </span>
          <ChevronDown className={cn("size-4 shrink-0 text-muted-foreground transition-transform", advancedOpen && "rotate-180")} />
        </CollapsibleTrigger>
        <CollapsibleContent className="flex flex-col gap-5 border-t border-border p-4">
          <Field
            label="플레이 가이드"
            htmlFor="scenario-guide"
            description="AI 답변에 영향을 주지 않는 안내 문구로 유저에게 플레이 방법을 알려주세요"
          >
            <InputBox count={scenario.playGuide.length} max={DRAFT_LIMITS.playGuide}>
              <BoxedTextarea
                id="scenario-guide"
                value={scenario.playGuide}
                maxLength={DRAFT_LIMITS.playGuide}
                onChange={(e) => patchScenario(scenarioId, { playGuide: e.target.value })}
                placeholder={PLAY_GUIDE_PLACEHOLDER}
                className="max-h-60 min-h-20"
              />
            </InputBox>
          </Field>
          <Field label="추천 답변" description="서로 다른 결과를 낳는 첫마디를 최대 3개까지 적어 주세요. 다른 행동이나 거절도 가능하게 두세요.">
            <div className="flex flex-col gap-2">
              {Array.from({ length: DRAFT_LIMITS.replySuggestions }, (_, slot) => {
                const value = scenario.replySuggestions[slot] ?? "";
                return (
                  <div key={slot}>
                    <InputBox count={value.length} max={DRAFT_LIMITS.replySuggestion}>
                      <input
                        value={value}
                        maxLength={DRAFT_LIMITS.replySuggestion}
                        onChange={(e) => setSuggestion(slot, e.target.value)}
                        placeholder="추천 답변을 입력해 주세요"
                        aria-label={`추천 답변 ${slot + 1}`}
                        className={boxedInputClass()}
                      />
                    </InputBox>
                    {value.trim() && <FollowUp key={scenario.id} draft={draft} update={update} scenario={scenario} index={slot} />}
                  </div>
                );
              })}
            </div>
          </Field>
        </CollapsibleContent>
      </Collapsible>

      <ConfirmDialog
        open={deleteIndex !== null}
        onOpenChange={(open) => !open && setDeleteIndex(null)}
        title="설정을 삭제할까요?"
        description="삭제된 설정은 다시 되돌릴 수 없어요"
        confirmLabel="확인"
        onConfirm={() => deleteIndex !== null && removeScenario(deleteIndex)}
      />
    </div>
  );
}
