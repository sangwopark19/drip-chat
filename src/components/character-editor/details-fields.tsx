"use client";

import { useMemo, useState, type ReactNode } from "react";
import { ChevronRight, UsersRound } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { isCustomTemplate, templateLabel, type SystemTemplate } from "@/lib/system-template";
import { CHARACTER_AI_SUMMARY_MAX, CHARACTER_PROMPT_MAX } from "@/lib/config";
import { pendingCastBlocks } from "@/lib/cast-import";
import { DRAFT_LIMITS, type DraftDetails } from "@/lib/validation/character";
import { AiGenerateButton } from "./ai-generate-button";
import { ChipInput } from "./chip-input";
import { BoxedTextarea, InfoTip, InputBox, RequiredMark } from "./field";
import { Fold } from "./fold";
import { GameSettings } from "./game-settings";
import { StatusWindowCard } from "./status-window-card";
import { SystemTemplateDialog } from "./system-template-dialog";
import { TAP } from "./tap";
import { hasProblem, type TabProps } from "./types";

const PLACEHOLDER_TIP = "내용에 {{char}}를 쓰면 캐릭터의 이름으로 {{user}}를 쓰면 유저의 이름으로 대체됩니다.";

/** 투킷 예시 문구 (브랜드만 드립챗으로) */
const DETAILS_PLACEHOLDER =
  "외모: 180cm, 72kg 옅은 갈색의 자연곱슬 머리의 장발. 항상 긴 앞머리로 가려진 눈.\n\n배경 스토리: 극 I, 극T 그 자체! 말수가 적어도 너무 적은 개발자. 효율이 떨어지는 일을 참지 못하는 극한의 효율충. 내성적인 성격 탓에 연애는커녕 모태솔로. 하지만… 마음속 어딘가에는 누군가와 연결되고 싶다는 갈망이 숨어 있다.\n\n직업: 아른의 서버 개발자";
const SIMULATION_PLACEHOLDER =
  "이름: 리오\n세계: 현대 대학 캠퍼스와 디지털 언더그라운드\n이야기: 조용한 컴퓨터공학과 학생 리오는 사실 유명한 화이트해커입니다. 당신이 사이버 공격에 연루되었을 때, 리오가 도움의 손길을 내밀고 자신의 비밀 작전실로 초대합니다. 함께 국제적 사이버 범죄 조직에 맞서며 위험한 모험을 시작하게 됩니다.\n등장인물: 리오, 당신, 사이버 범죄 조직원들, 리오의 해커 네트워크";

type TagKey = "jobs" | "interestTags" | "likeTags" | "dislikeTags";
type TextKey = "height" | "weight";

const TAG_FIELDS: { key: TagKey; label: string; placeholder: string }[] = [
  { key: "jobs", label: "직업", placeholder: "직업을 적고 엔터" },
  { key: "interestTags", label: "관심사", placeholder: "관심사를 적고 엔터" },
  { key: "likeTags", label: "좋아하는 것", placeholder: "좋아하는 것을 적고 엔터" },
  { key: "dislikeTags", label: "싫어하는 것", placeholder: "싫어하는 것을 적고 엔터" },
];

/** 자동 생성 결과를 입력 한도에 맞춘다. 날짜·장소는 시작 상황 탭의 값이라 따로 돌려준다 */
function sanitizeDetails(raw: DraftDetails | undefined): Partial<DraftDetails> {
  if (!raw || typeof raw !== "object") return {};
  const out: Partial<DraftDetails> = {};
  const str = (v: unknown, max: number) => (typeof v === "string" && v.trim() ? v.trim().slice(0, max) : undefined);
  const tags = (v: unknown) =>
    Array.isArray(v)
      ? [...new Set(v.filter((t): t is string => typeof t === "string").map((t) => t.trim().slice(0, DRAFT_LIMITS.detailTag)))]
          .filter(Boolean)
          .slice(0, DRAFT_LIMITS.detailTags)
      : undefined;
  for (const key of ["height", "weight", "date", "location"] as const) {
    const value = str(raw[key], DRAFT_LIMITS.detailShort);
    if (value) out[key] = value;
  }
  for (const { key } of TAG_FIELDS) {
    const list = tags(raw[key]);
    if (list?.length) out[key] = list;
  }
  return out;
}

/** 2. 캐릭터 설정: 상세 프롬프트(위에 시스템 템플릿 줄) + 세계관 연결 + 상세 정보. 휴대폰 첫 화면에서 바로 쓰도록 프롬프트가 맨 위다 */
export function DetailsFields({ draft, update, problems, onOpenCast, world, guideline, allowDesign }: TabProps & {
  onOpenCast: () => void;
  world?: ReactNode;
  guideline: ReactNode;
  allowDesign: boolean;
}) {
  const [templateOpen, setTemplateOpen] = useState(false);
  // 예전 '등장인물 카드 추가' 도우미가 상세 프롬프트 끝에 붙여 둔 블록 중 아직 카드가 없는 인물 (등장인물 탭에서 카드로 옮길 수 있다).
  const legacyCast = useMemo(() => pendingCastBlocks(draft.systemPrompt, draft.cast).length, [draft.systemPrompt, draft.cast]);
  const template = draft.systemTemplate;
  const custom = isCustomTemplate(template);
  const max = CHARACTER_PROMPT_MAX;
  const promptInvalid = hasProblem(problems, "systemPrompt");

  let label = "캐릭터 상세 프롬프트";
  let description: ReactNode = (
    <>
      캐릭터의 프롬프트를 {guideline}을 지켜 상세히 입력해 주세요
    </>
  );
  let placeholder = DETAILS_PLACEHOLDER;
  if (template === "simulation") {
    if (draft.chatSettings.game) label = "세계관과 등장인물";
    description = (
      <>
        세계관과 캐릭터 정보를 적어 주세요. {guideline}을 지켜주세요
      </>
    );
    placeholder = SIMULATION_PLACEHOLDER;
  } else if (custom) {
    label = "프롬프트";
    description = "원하는 상황이나 대화를 자유롭게 적어 주세요.";
    placeholder = "자유롭게 작성해주세요";
  }

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-2">
        <div className="flex flex-col gap-1">
          <span className="flex items-center gap-1">
            <Label htmlFor="character-prompt" className="gap-1 text-[17px] font-bold">
              {label}
              <RequiredMark />
            </Label>
            <InfoTip>{PLACEHOLDER_TIP}</InfoTip>
          </span>
          <p className="text-[13px] leading-relaxed text-muted-foreground"><span className="font-semibold text-primary">AI 설정 · 비공개</span>　{description}</p>
        </div>
        <InputBox
          count={draft.systemPrompt.length}
          max={max}
          invalid={promptInvalid}
          header={!draft.chatSettings.game && (
            <button
              type="button"
              onClick={() => setTemplateOpen(true)}
              className="flex h-11 items-center gap-2 rounded-t-xl border-b border-border px-3 text-left text-sm transition-colors hover:bg-accent/50"
            >
              <span className="text-muted-foreground">시스템 템플릿</span>
              <span className="min-w-0 flex-1 truncate font-medium">{templateLabel(template)}</span>
              <ChevronRight className="size-4 shrink-0 text-muted-foreground" />
            </button>
          )}
          footer={
            custom ? undefined : (
              <AiGenerateButton
                kind="systemPrompt"
                draft={draft}
                overwrite={Boolean(draft.systemPrompt.trim())}
                successMessage="상세 프롬프트를 자동 생성했어요"
                onResult={({ systemPrompt }) => {
                  if (systemPrompt) update({ systemPrompt: systemPrompt.slice(0, max) });
                }}
              />
            )
          }
        >
          <BoxedTextarea
            id="character-prompt"
            value={draft.systemPrompt}
            maxLength={Math.max(max, draft.systemPrompt.length)}
            onChange={(e) => update({ systemPrompt: e.target.value })}
            placeholder={placeholder}
            aria-invalid={promptInvalid || draft.systemPrompt.length > max || undefined}
            className="max-h-[75dvh] min-h-[min(50dvh,32rem)] resize-y overflow-y-auto leading-[1.75] md:text-base"
          />
        </InputBox>
        {draft.systemPrompt.length > max && (
          <p className="text-xs text-destructive">
            캐릭터 상세 설정 최대 길이를 초과했어요 ({max.toLocaleString()}자까지)
          </p>
        )}
      </div>

      {draft.chatSettings.game && <GameSettings draft={draft} update={update} problems={problems} />}

      {world}

      <Fold title="AI용 인물 요약" open={hasProblem(problems, "aiSummary")} summary={draft.aiSummary.trim()}
        badge={<span className="text-xs font-normal text-muted-foreground">비공개 · 선택</span>}>
        <div className="flex flex-col gap-2">
          <p className="text-xs leading-relaxed text-muted-foreground">
            {custom
              ? "커스텀 템플릿에서는 보관만 해요. 대화할 때는 위 프롬프트를 사용해요."
              : "대화할 때 AI가 참고해요. 상세 프롬프트로 충분하면 비워 두세요."}
          </p>
          <InputBox count={draft.aiSummary.length} max={CHARACTER_AI_SUMMARY_MAX} invalid={hasProblem(problems, "aiSummary")}>
            <BoxedTextarea
              aria-label="AI용 인물 요약"
              id="character-ai-summary"
              value={draft.aiSummary}
              onChange={(e) => update({ aiSummary: e.target.value })}
              aria-invalid={draft.aiSummary.length > CHARACTER_AI_SUMMARY_MAX || undefined}
              placeholder="인물의 성격과 관계를 짧게 정리해 주세요"
              className="max-h-64"
            />
          </InputBox>
        </div>
      </Fold>

      <button
        type="button"
        onClick={onOpenCast}
        className="flex items-center gap-3 rounded-xl border border-border px-4 py-3.5 text-left transition-colors hover:bg-accent/50"
      >
        <UsersRound className="size-5 shrink-0 text-primary" />
        <span className="flex min-w-0 flex-1 flex-col gap-0.5">
          <span className="text-[15px] font-semibold">여러 인물이 나오는 작품인가요?</span>
          <span className="text-xs leading-relaxed text-muted-foreground">
            {legacyCast > 0
              ? `상세 프롬프트에 적어 둔 ${legacyCast}명을 「등장인물」 탭에서 인물 카드로 옮길 수 있어요.`
              : "「등장인물」 탭에서 인물마다 카드를 만들어 주세요."}
          </span>
        </span>
        <ChevronRight className="size-4 shrink-0 text-muted-foreground" />
      </button>

      {custom && (
        <div className="flex items-start justify-between gap-4 rounded-xl border border-border px-4 py-3.5">
          <div className="flex min-w-0 flex-col gap-1">
            <Label htmlFor="custom-images" className="text-[15px] font-semibold">채팅에서 캐릭터 이미지 표시</Label>
            <p className="text-xs text-muted-foreground">감정 이미지와 본문 이미지 코드를 사용할 수 있어요.</p>
          </div>
          <Switch
            id="custom-images"
            className={TAP}
            checked={template === "custom"}
            onCheckedChange={(on) => update({ systemTemplate: on ? "custom" : "custom_plus" })}
          />
        </div>
      )}

      {!draft.chatSettings.game && <StatusWindowCard allowDesign={allowDesign} draft={draft} update={update} problems={problems} />}

      <DetailsCard draft={draft} update={update} problems={problems} />

      <SystemTemplateDialog
        open={templateOpen}
        onOpenChange={setTemplateOpen}
        value={template}
        onChange={(next: SystemTemplate) => update({ systemTemplate: next })}
      />
    </div>
  );
}

/**
 * 「상세 정보」 접힘 카드: 작품 소개에 보이는 프로필 정보. AI에는 보내지 않는다.
 * 날짜·장소는 AI에 전달되는 값이라 2026-12부터 시작 상황 탭에서 시작 설정마다 받는다(scenario-start-fields.tsx).
 */
function DetailsCard({ draft, update }: TabProps) {
  const details = draft.details;

  function setText(key: TextKey, value: string) {
    update((d) => ({ details: { ...d.details, [key]: value || undefined } }));
  }

  function setTags(key: TagKey, value: string[]) {
    update((d) => ({ details: { ...d.details, [key]: value } }));
  }

  const filled = [details.height, details.weight, ...TAG_FIELDS.flatMap(({ key }) => details[key] ?? [])].filter(Boolean).join(" · ");
  const blankBasics = !draft.name.trim() || !draft.description.trim() || !draft.systemPrompt.trim();

  return (
    <Fold title="상세 정보" summary={filled} hint="작품 상세에서 독자에게 보여 줘요. AI에는 전달하지 않아요.">
      <div className="grid grid-cols-2 gap-3">
        <TextField id="detail-height" label="키" value={details.height} placeholder="키를 입력해 주세요" onChange={(v) => setText("height", v)} />
        <TextField
          id="detail-weight"
          label="몸무게"
          value={details.weight}
          placeholder="몸무게를 입력해 주세요"
          onChange={(v) => setText("weight", v)}
        />
      </div>

      {TAG_FIELDS.map(({ key, label, placeholder }) => (
        <div key={key} className="flex min-w-0 flex-col gap-2">
          <Label htmlFor={`detail-${key}`} className="text-sm font-semibold">
            {label}
          </Label>
          <ChipInput
            id={`detail-${key}`}
            value={details[key] ?? []}
            onChange={(next) => setTags(key, next)}
            max={DRAFT_LIMITS.detailTags}
            maxLength={DRAFT_LIMITS.detailTag}
            prefix="#"
            placeholder={placeholder}
          />
        </div>
      ))}

      <AiGenerateButton
        kind="details"
        draft={draft}
        disabledReason={blankBasics ? "이름·소개·프롬프트를 먼저 입력해 주세요" : undefined}
        successMessage="상세 정보를 자동 생성했어요"
        onResult={({ details: generated }) => {
          const { date, location, ...next } = sanitizeDetails(generated);
          update((d) => ({
            details: { ...d.details, ...next },
            // 자동 생성한 첫 대화 날짜·장소는 비어 있는 기본 시작 설정에만 넣는다.
            scenarios: d.scenarios.map((s, i) =>
              i === 0 ? { ...s, date: s.date?.trim() ? s.date : (date ?? s.date), location: s.location?.trim() ? s.location : (location ?? s.location) } : s,
            ),
          }));
        }}
        className="h-11 w-full"
      />
    </Fold>
  );
}

function TextField({
  id,
  label,
  value,
  placeholder,
  onChange,
}: {
  id: string;
  label: string;
  value: string | undefined;
  placeholder: string;
  onChange: (value: string) => void;
}) {
  return (
    <div className="flex min-w-0 flex-col gap-2">
      <Label htmlFor={id} className="text-sm font-semibold">
        {label}
      </Label>
      <Input
        id={id}
        value={value ?? ""}
        maxLength={DRAFT_LIMITS.detailShort}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        className="h-11"
      />
    </div>
  );
}
