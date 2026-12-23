"use client";

import type { ReactNode } from "react";
import { BookOpen, LockKeyhole, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { CHARACTER_DESCRIPTION_MAX, CHARACTER_NAME_MAX, CHARACTER_PROMPT_MAX } from "@/lib/config";
import { isCustomTemplate } from "@/lib/system-template";
import { DEFAULT_SCENARIO_TITLE, DRAFT_LIMITS, emptyScenario, type DraftScenario } from "@/lib/validation/character";
import { AiGenerateButton } from "./ai-generate-button";
import { BoxedTextarea, boxedInputClass, Field, InputBox } from "./field";
import { IdeaDialog } from "./idea-dialog";
import { IntroField } from "./intro-field";
import { MainImageField } from "./main-image-field";
import { CONDITION_MAX, exampleAction, patchAffinity, patchOpening, readAffinity, simpleExample } from "./simple-draft";
import { hasProblem, type EditorImageConfig, type TabProps } from "./types";

type SimpleProps = TabProps & {
  imageConfig: EditorImageConfig;
  characterId?: string;
  active: number;
  onActiveChange: (index: number) => void;
  /** 채팅 게임일 때만 전달하는 게임 설정 */
  children?: ReactNode;
};

function AffinitySettings({ draft, update }: Pick<TabProps, "draft" | "update">) {
  const affinity = readAffinity(draft.chatSettings);
  if (!affinity) return (
    <p className="text-sm text-muted-foreground">기존 상태창 설정을 유지해요. 캐릭터 설정 탭에서 수정할 수 있어요.</p>
  );
  function patch(change: Parameters<typeof patchAffinity>[1]) {
    update(d => ({ chatSettings: patchAffinity(d.chatSettings, change) }));
  }
  return (
    <section className="grid gap-4 rounded-xl border bg-card p-4">
      <div className="flex items-center justify-between gap-4">
        <div className="grid gap-1">
          <label htmlFor="simple-affinity" className="text-[15px] font-semibold">호감도와 감정 표시</label>
          <p id="simple-affinity-help" className="text-xs leading-relaxed text-muted-foreground">
            독자에게 보이는 상태창이에요. AI가 대화에 따라 값을 바꿔요.
          </p>
        </div>
        <Switch id="simple-affinity" checked={affinity.enabled} aria-describedby="simple-affinity-help"
          onCheckedChange={enabled => patch({ enabled })} />
      </div>
      {affinity.enabled && (
        <>
          <div className="grid gap-1 border-t pt-4">
            <div className="flex justify-between text-sm font-medium">
              <label htmlFor="simple-affinity-value">시작 호감도</label>
              <output htmlFor="simple-affinity-value" className="font-semibold text-primary tabular-nums">{affinity.initial} / 100</output>
            </div>
            <input type="range" min="0" max="100" step="1" id="simple-affinity-value" value={affinity.initial}
              className="h-9 w-full cursor-pointer accent-primary" onChange={e => patch({ initial: e.target.valueAsNumber })} />
          </div>
          <Field label="호감도가 오르내리는 조건" htmlFor="simple-affinity-condition">
            <InputBox count={affinity.condition.length} max={CONDITION_MAX}>
              <BoxedTextarea id="simple-affinity-condition" className="min-h-16" value={affinity.condition} maxLength={CONDITION_MAX}
                placeholder="약속을 지키면 3 오르고, 거짓말을 하면 5 내려간다." onChange={e => patch({ condition: e.target.value })} />
            </InputBox>
          </Field>
        </>
      )}
    </section>
  );
}

/** 모드를 오갈 때 변환이나 별도 저장 없이 상세 편집기와 같은 초안을 수정한다. */
export function SimpleEditor({ draft, update, problems, imageConfig, characterId, active, onActiveChange, children }: SimpleProps) {
  const game = Boolean(children);
  const example = simpleExample(game);
  const action = exampleAction(draft, game);
  const nameInvalid = hasProblem(problems, "name");
  const introInvalid = hasProblem(problems, "description") || draft.description.length > CHARACTER_DESCRIPTION_MAX;
  const promptInvalid = hasProblem(problems, "systemPrompt") || draft.systemPrompt.length > CHARACTER_PROMPT_MAX;
  const index = Math.min(Math.max(0, active), Math.max(0, draft.scenarios.length - 1));
  const scene = draft.scenarios[index];
  const titleInvalid = hasProblem(problems, "scenarioTitle", index);
  const situationInvalid = hasProblem(problems, "situation", index) || scene?.situation.length > DRAFT_LIMITS.situation;
  const messageInvalid = hasProblem(problems, "firstMessage", index) || scene?.firstMessage.length > DRAFT_LIMITS.firstMessage;

  function editScene(change: Partial<Pick<DraftScenario, "title" | "situation" | "firstMessage">>) {
    update(d => patchOpening(d, scene.id, change));
  }

  return (
    <div className="flex min-w-0 flex-col gap-7" data-track-mask>
      <section className="flex min-w-0 flex-col gap-4">
        <div className="flex min-h-9 flex-wrap items-center justify-between gap-2">
          <h2 className="text-lg font-bold tracking-tight">{game ? "게임 소개" : "캐릭터 소개"}</h2>
          {action && <div className="flex items-center gap-1.5">
            <Button type="button" variant="outline" size="sm" className="h-9 text-primary" onClick={() => update(d => {
              const next = exampleAction(d, game);
              return next?.empty === action.empty ? next.patch : {};
            })}>
              <BookOpen aria-hidden /> {action.label}
            </Button>
            {action.empty && <IdeaDialog draft={draft} update={update} />}
          </div>}
        </div>
        <Field label={game ? "게임 제목" : "캐릭터 이름"} htmlFor="character-name" required>
          <InputBox count={draft.name.length} max={CHARACTER_NAME_MAX} invalid={nameInvalid}>
            <input id="character-name" value={draft.name} placeholder={example.name}
              className={boxedInputClass()} maxLength={CHARACTER_NAME_MAX} aria-invalid={nameInvalid || undefined}
              onChange={e => update({ name: e.target.value })} />
          </InputBox>
        </Field>
        <Field label="작품 소개" htmlFor="character-description" required
          description="독자가 작품을 고를 때 보는 글이에요. 대화에 필요한 내용은 아래 AI 설정에 적어 주세요.">
          {draft.introFormat === "plain" ? (
            <InputBox count={draft.description.length} max={CHARACTER_DESCRIPTION_MAX} invalid={introInvalid}>
              <BoxedTextarea id="character-description" className="max-h-72" placeholder={example.description}
                value={draft.description} aria-invalid={introInvalid || undefined}
                onChange={e => update({ description: e.target.value })} />
            </InputBox>
          ) : <IntroField draft={draft} update={update} problems={problems} />}
        </Field>
        <MainImageField draft={draft} update={update} problems={problems} imageConfig={imageConfig} characterId={characterId} />
      </section>

      <section className="flex min-w-0 flex-col gap-4 border-t pt-6">
        <h2 className="flex items-center gap-2 text-lg font-bold tracking-tight">
          <LockKeyhole aria-hidden className="size-4 text-primary" /> AI 설정
          <span className="text-xs font-semibold text-primary">비공개</span>
        </h2>
        <Field label={game ? "세계관과 등장인물" : "성격과 말투"} htmlFor="character-prompt" required
          description={game ? "이야기의 배경과 인물별 역할, 비밀을 적어 주세요." : "독자와의 관계, 말버릇, 숨겨 둔 사연을 적어 주세요."}
          info={"{{user}}는 독자 이름으로, {{char}}는 작품 이름으로 바뀌어요."}>
          <InputBox count={draft.systemPrompt.length} max={CHARACTER_PROMPT_MAX} invalid={promptInvalid}
            footer={!isCustomTemplate(draft.systemTemplate) && (
              <AiGenerateButton kind="systemPrompt" draft={draft} overwrite={Boolean(draft.systemPrompt.trim())}
                disabledReason={!draft.name.trim() && !draft.description.trim() ? "이름이나 작품 소개를 먼저 적어 주세요." : undefined}
                onResult={({ systemPrompt }) => { if (systemPrompt) update({ systemPrompt }); }}>
                AI로 설정 쓰기
              </AiGenerateButton>
            )}>
            <BoxedTextarea id="character-prompt" className="min-h-36 max-h-[50dvh] resize-y"
              value={draft.systemPrompt} placeholder={example.systemPrompt} aria-invalid={promptInvalid || undefined}
              onChange={e => update({ systemPrompt: e.target.value })} />
          </InputBox>
        </Field>
      </section>

      {game ? children : <AffinitySettings draft={draft} update={update} />}

      <section className="flex min-w-0 flex-col gap-4 border-t pt-6">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-lg font-bold tracking-tight">첫 장면</h2>
          {draft.scenarios.length > 1 && (
            <select aria-label="편집할 시작 설정" className="h-10 max-w-full rounded-lg border bg-card px-2 text-base sm:text-sm"
              value={index} onChange={e => onActiveChange(Number(e.target.value))}>
              {draft.scenarios.map((s, i) => <option key={s.id} value={i}>{i + 1}. {s.title.trim() || "제목 없음"}</option>)}
            </select>
          )}
        </div>
        {scene ? (
          <>
            {(draft.scenarios.length > 1 || scene.title !== DEFAULT_SCENARIO_TITLE || titleInvalid) && (
              <Field label="시작 설정 이름" htmlFor="scenario-title" required>
                <InputBox count={scene.title.length} max={DRAFT_LIMITS.scenarioTitle} invalid={titleInvalid}>
                  <input id="scenario-title" value={scene.title} className={boxedInputClass()} placeholder={DEFAULT_SCENARIO_TITLE}
                    maxLength={DRAFT_LIMITS.scenarioTitle} aria-invalid={titleInvalid || undefined}
                    onChange={e => editScene({ title: e.target.value })} />
                </InputBox>
              </Field>
            )}
            <Field label="첫 상황" htmlFor="scenario-situation" required description="독자가 대화를 열면 가장 먼저 읽는 장면이에요.">
              <InputBox count={scene.situation.length} max={DRAFT_LIMITS.situation} invalid={situationInvalid}>
                <BoxedTextarea id="scenario-situation" className="max-h-72" placeholder={example.situation}
                  value={scene.situation} aria-invalid={situationInvalid || undefined}
                  onChange={e => editScene({ situation: e.target.value })} />
              </InputBox>
            </Field>
            <Field label="첫 대사" htmlFor="scenario-first-message" required>
              <InputBox count={scene.firstMessage.length} max={DRAFT_LIMITS.firstMessage} invalid={messageInvalid}>
                <BoxedTextarea id="scenario-first-message" className="min-h-20 max-h-60" placeholder={example.firstMessage}
                  value={scene.firstMessage} aria-invalid={messageInvalid || undefined}
                  onChange={e => editScene({ firstMessage: e.target.value })} />
              </InputBox>
            </Field>
            <AiGenerateButton kind="scenario" draft={draft} scenarioIndex={index} className="h-9 self-end"
              overwrite={Boolean(scene.situation.trim() || scene.firstMessage.trim())}
              disabledReason={!draft.description.trim() && !draft.systemPrompt.trim() ? "작품 소개나 AI 설정을 먼저 적어 주세요." : undefined}
              successMessage="첫 상황과 첫 대사를 만들었어요. 공개할 내용을 확인해 주세요."
              onResult={({ situation, firstMessage }) => { if (situation && firstMessage) editScene({ situation, firstMessage }); }}>
              AI로 첫 장면 쓰기
            </AiGenerateButton>
          </>
        ) : (
          <Button type="button" variant="outline" onClick={() => update({ scenarios: [emptyScenario(DEFAULT_SCENARIO_TITLE)] })}>
            <Plus /> 기본 설정 만들기
          </Button>
        )}
      </section>
    </div>
  );
}
