"use client";

import { useRef } from "react";
import type { CharacterDetails } from "@/db/schema";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Textarea } from "@/components/ui/textarea";
import { CHARACTER_NAME_MAX, CHARACTER_PROMPT_MAX } from "@/lib/config";
import { PAIRING_OPTIONS } from "@/lib/pairing";
import { DRAFT_LIMITS, hasAnyDetail, type CharacterDraft } from "@/lib/validation/character";
import { AiGenerateButton } from "./ai-generate-button";
import { Field, InfoBox, optionCard, Section } from "./field";
import type { TabProps } from "./types";

type DetailField = { key: keyof CharacterDetails; label: string; placeholder: string };

/** 기본 정보에서 함께 받는 핵심 사실 (AI 생성·이미지 프롬프트의 기준) */
const CORE_DETAILS: DetailField[] = [
  { key: "gender", label: "성별", placeholder: "예: 남성" },
  { key: "age", label: "나이", placeholder: "예: 29세" },
];

const BASIC_DETAILS: DetailField[] = [
  { key: "height", label: "키", placeholder: "예: 187cm" },
  { key: "weight", label: "몸무게", placeholder: "비워 두어도 괜찮아요" },
  { key: "job", label: "직업", placeholder: "예: 동네 서점 주인" },
];

const PERSONA_DETAILS: DetailField[] = [
  { key: "appearance", label: "외모", placeholder: "예: 이마를 덮는 흑발, 늘 소매를 걷은 셔츠 차림" },
  { key: "personality", label: "성격", placeholder: "예: 무뚝뚝하지만 세심하고 다정함" },
  { key: "speechStyle", label: "말투", placeholder: "예: 짧은 반말, 쑥스러우면 말끝을 흐림" },
  { key: "likes", label: "좋아하는 것", placeholder: "예: 오래된 책 냄새, 비 오는 날" },
  { key: "dislikes", label: "싫어하는 것", placeholder: "예: 시끄러운 곳, 거짓말" },
  { key: "interests", label: "관심사", placeholder: "예: 필름 카메라, 길고양이" },
];

const PLACEHOLDER_TOKENS = ["{{char}}", "{{user}}"] as const;

export function SettingsTab({ draft, update }: TabProps) {
  const promptRef = useRef<HTMLTextAreaElement>(null);

  function setDetail(key: keyof CharacterDetails, value: string) {
    update((d) => ({ details: { ...d.details, [key]: value } }));
  }

  /** 커서 위치에 {{char}} / {{user}}를 넣는다. */
  function insertToken(token: string) {
    const el = promptRef.current;
    const value = draft.systemPrompt;
    const start = el?.selectionStart ?? value.length;
    const end = el?.selectionEnd ?? value.length;
    const next = value.slice(0, start) + token + value.slice(end);
    if (next.length > CHARACTER_PROMPT_MAX) return;
    update({ systemPrompt: next });
    requestAnimationFrame(() => {
      el?.focus();
      el?.setSelectionRange(start + token.length, start + token.length);
    });
  }

  const detailInput = ({ key, label, placeholder }: DetailField) => (
    <Field key={key} label={label} htmlFor={`detail-${key}`}>
      <Input
        id={`detail-${key}`}
        value={draft.details[key] ?? ""}
        maxLength={DRAFT_LIMITS.detail}
        onChange={(e) => setDetail(key, e.target.value)}
        placeholder={placeholder}
        className="h-10"
      />
    </Field>
  );

  return (
    <div className="flex flex-col gap-4">
      <Section
        title="기본 정보"
        description="여기서 정한 이름·관계 장르·성별·나이를 기준으로 AI 자동 생성과 대표 이미지 프롬프트를 만들어요."
      >
        <Field label="이름" htmlFor="character-name" required count={draft.name.length} max={CHARACTER_NAME_MAX}>
          <Input
            id="character-name"
            value={draft.name}
            maxLength={CHARACTER_NAME_MAX}
            onChange={(e) => update({ name: e.target.value })}
            placeholder="캐릭터 이름을 입력하세요"
            className="h-10"
          />
        </Field>
        <Field
          label="관계 장르"
          required
          hint="홈·랭킹의 BL·HL 탭과 추천에 쓰여요. 대화를 시작할 때 BL은 남성, HL은 여성 페르소나를 먼저 골라 줘요."
        >
          <RadioGroup
            value={draft.pairing}
            onValueChange={(v) => update({ pairing: v as CharacterDraft["pairing"] })}
            className="grid-cols-1 sm:grid-cols-2"
            aria-label="관계 장르"
          >
            {PAIRING_OPTIONS.map((p) => (
              <Label key={p.value} htmlFor={`pairing-${p.value}`} className={optionCard}>
                <RadioGroupItem id={`pairing-${p.value}`} value={p.value} className="mt-0.5" />
                <span className="flex flex-col gap-0.5">
                  <span className="font-semibold">{p.label}</span>
                  <span className="text-xs leading-relaxed text-muted-foreground">{p.description}</span>
                </span>
              </Label>
            ))}
          </RadioGroup>
        </Field>
        <div className="grid gap-4 sm:grid-cols-2">{CORE_DETAILS.map(detailInput)}</div>
      </Section>

      <Section
        title="상세 정보"
        description="채워 둔 항목은 AI에게 캐릭터 정보로 전달돼요. 필요한 것만 입력해도 괜찮아요."
        action={
          <AiGenerateButton
            kind="details"
            draft={draft}
            overwrite={false}
            disabledReason={
              !draft.name.trim() || (!hasAnyDetail(draft.details) && !draft.description.trim() && !draft.systemPrompt.trim())
                ? "이름과 성별·나이 같은 정보를 하나 이상 먼저 입력해 주세요"
                : undefined
            }
            successMessage="비어 있는 항목만 AI가 채웠어요. 확인하고 다듬어 주세요"
            onResult={({ details }) => {
              if (!details) return;
              update((d) => {
                const next = { ...d.details };
                for (const [key, value] of Object.entries(details) as [keyof CharacterDetails, string | undefined][]) {
                  if (value && !next[key]?.trim()) next[key] = value.slice(0, DRAFT_LIMITS.detail);
                }
                return { details: next };
              });
            }}
          >
            AI 자동 생성
          </AiGenerateButton>
        }
      >
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">{BASIC_DETAILS.map(detailInput)}</div>
        <div className="grid gap-4 sm:grid-cols-2">{PERSONA_DETAILS.map(detailInput)}</div>
      </Section>

      <Section
        title={
          <span className="flex items-center gap-1">
            캐릭터 설정<span className="text-primary">*</span>
          </span>
        }
        description="AI가 캐릭터를 연기할 때 가장 중요하게 참고하는 내용이에요. 배경, 성격, 말투, 사용자와의 관계를 구체적으로 적어 주세요."
        action={
          <AiGenerateButton
            kind="systemPrompt"
            draft={draft}
            overwrite={Boolean(draft.systemPrompt.trim())}
            onResult={({ text }) => {
              if (text) update({ systemPrompt: text.slice(0, CHARACTER_PROMPT_MAX) });
            }}
          >
            AI로 설정 초안 쓰기
          </AiGenerateButton>
        }
      >
        <Field
          label="설정"
          htmlFor="character-prompt"
          count={draft.systemPrompt.length}
          max={CHARACTER_PROMPT_MAX}
          hint={`등록하려면 ${DRAFT_LIMITS.systemPromptMinForPublish}자 이상 입력해야 해요.`}
          action={
            <div className="flex gap-1">
              {PLACEHOLDER_TOKENS.map((token) => (
                <Button
                  key={token}
                  type="button"
                  variant="outline"
                  size="xs"
                  onClick={() => insertToken(token)}
                  className="font-mono"
                >
                  {token}
                </Button>
              ))}
            </div>
          }
        >
          <Textarea
            ref={promptRef}
            id="character-prompt"
            value={draft.systemPrompt}
            maxLength={CHARACTER_PROMPT_MAX}
            onChange={(e) => update({ systemPrompt: e.target.value })}
            placeholder={
              "[배경]\n{{char}}는 바닷가 마을에서 작은 서점을 운영한다.\n\n[성격]\n말수가 적지만 관찰력이 뛰어나다.\n\n[{{user}}와의 관계]\n{{user}}는 요즘 자주 들르는 단골손님이다."
            }
            className="max-h-[60vh] min-h-72 leading-relaxed"
          />
        </Field>
        <InfoBox>
          <p>
            <code className="rounded bg-muted px-1 py-0.5 font-mono text-foreground">{"{{char}}"}</code>는 캐릭터 이름으로,{" "}
            <code className="rounded bg-muted px-1 py-0.5 font-mono text-foreground">{"{{user}}"}</code>는 대화하는 사용자의
            이름(페르소나)으로 바뀌어 AI에게 전달돼요. 바로 뒤에 붙인 조사(은/는, 이/가, 을/를, 와/과 등)는 이름 받침에 맞게
            바뀌어요. 시작 상황과 로어북에서도 똑같이 쓸 수 있어요.
          </p>
        </InfoBox>
      </Section>
    </div>
  );
}
