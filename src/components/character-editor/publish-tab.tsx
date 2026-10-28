"use client";

import { useState, type ReactNode } from "react";
import { Check, Crown, Loader2, MessageSquarePlus, ShieldCheck, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import {
  CHARACTER_TAGS_MAX,
  EXCLUSIVE_LOCK_DAYS,
  LENGTH_INCLUDED_CHARS,
  OUTPUT_LEVELS,
  POINT_NAME,
  STAR_NAME,
  THINKING_LEVELS,
} from "@/lib/config";
import { formatDate } from "@/lib/format";
import { PAIRING_OPTIONS } from "@/lib/pairing";
import { cn } from "@/lib/utils";
import { DRAFT_LIMITS, normalizeTag, type CharacterDraft, type DraftChatSettings } from "@/lib/validation/character";
import { ChipInput } from "./chip-input";
import { ConfirmDialog } from "./confirm-dialog";
import { Field, InfoBox, Section } from "./field";
import { TagRequestDialog } from "./tag-request-dialog";
import type { EditorCategory, EditorModel, EditorReview, EditorViewer, TabProps } from "./types";
import { VoicePicker } from "./voice-picker";

const NONE = "__none";

const VISIBILITY_OPTIONS: { value: CharacterDraft["visibility"]; label: string; description: string }[] = [
  { value: "public", label: "공개", description: "누구나 목록과 검색에서 찾아 대화할 수 있어요. 등록 심사를 거쳐요." },
  { value: "link", label: "링크 공개", description: "목록·검색에는 보이지 않고, 링크를 아는 사람만 대화할 수 있어요. 등록 심사를 거쳐요." },
  { value: "private", label: "비공개", description: "나만 볼 수 있어요." },
];

const optionCard =
  "flex cursor-pointer items-start gap-2.5 rounded-xl border border-border px-3.5 py-3 font-normal transition-colors hover:bg-accent/50 has-[[data-state=checked]]:border-primary has-[[data-state=checked]]:bg-primary/10";

export type ExclusiveInfo = { since: string; unlockAt: string; locked: boolean } | null;

export function PublishTab({
  draft,
  update,
  categories,
  models,
  viewer,
  primaryTags,
  review,
  published,
  exclusive,
  exclusiveBonusRate,
  adultLocked,
  onDelete,
  deleting,
}: TabProps & {
  categories: EditorCategory[];
  models: EditorModel[];
  viewer: EditorViewer;
  primaryTags: string[];
  review: EditorReview;
  published: boolean;
  /** 저장된 드립 온리 정보 (해제 가능일) */
  exclusive: ExclusiveInfo;
  exclusiveBonusRate: number;
  /** 등록된 성인 캐릭터라 성인 설정을 끌 수 없음 */
  adultLocked: boolean;
  /** 편집 중인 캐릭터를 삭제한다. 새 캐릭터면 undefined */
  onDelete?: () => void;
  deleting?: boolean;
}) {
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [confirmExclusive, setConfirmExclusive] = useState(false);
  const [tagRequestOpen, setTagRequestOpen] = useState(false);

  const primarySet = new Set(primaryTags);
  const chosenPrimary = draft.tags.filter((t) => primarySet.has(t));
  const customTags = draft.tags.filter((t) => !primarySet.has(t));
  const exclusiveLocked = Boolean(exclusive?.locked && draft.isExclusive);

  function togglePrimary(tag: string) {
    update((d) => {
      if (d.tags.includes(tag)) return { tags: d.tags.filter((t) => t !== tag) };
      if (d.tags.length >= CHARACTER_TAGS_MAX) return {};
      return { tags: [...d.tags, tag] };
    });
  }

  function patchChat(patch: Partial<DraftChatSettings>) {
    update((d) => {
      const next: DraftChatSettings = { ...d.chatSettings, ...patch };
      for (const key of Object.keys(next) as (keyof DraftChatSettings)[]) {
        if (next[key] === undefined) delete next[key];
      }
      return { chatSettings: next };
    });
  }

  return (
    <div className="flex flex-col gap-4">
      {published && review.status !== "approved" && <ReviewNotice review={review} />}

      <Section title="분류" description="사용자가 캐릭터를 찾을 때 쓰는 정보예요.">
        <Field
          label="관계 장르"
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

        <Field label="카테고리" htmlFor="character-category">
          <Select value={draft.categoryId ?? NONE} onValueChange={(v) => update({ categoryId: v === NONE ? null : v })}>
            <SelectTrigger id="character-category" className="w-full data-[size=default]:h-10">
              <SelectValue placeholder="카테고리 선택" />
            </SelectTrigger>
            <SelectContent position="popper">
              <SelectItem value={NONE}>선택 안 함</SelectItem>
              {categories.map((c) => (
                <SelectItem key={c.id} value={c.id}>
                  {c.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Field>

        <Field
          label="해시태그"
          count={draft.tags.length}
          max={CHARACTER_TAGS_MAX}
          action={
            <Button type="button" variant="ghost" size="xs" onClick={() => setTagRequestOpen(true)} className="text-muted-foreground">
              <MessageSquarePlus /> 태그 제안
            </Button>
          }
          hint={`대표 태그를 고르고, 원하는 태그는 직접 입력해요 (Enter·쉼표, 태그당 ${DRAFT_LIMITS.tag}자).`}
        >
          {primaryTags.length > 0 && (
            <div className="flex flex-wrap gap-1.5">
              {primaryTags.map((tag) => {
                const active = chosenPrimary.includes(tag);
                return (
                  <button
                    key={tag}
                    type="button"
                    onClick={() => togglePrimary(tag)}
                    aria-pressed={active}
                    disabled={!active && draft.tags.length >= CHARACTER_TAGS_MAX}
                    className={cn(
                      "inline-flex h-8 items-center gap-1 rounded-full border px-3 text-xs font-medium transition-colors disabled:opacity-40",
                      active
                        ? "border-primary bg-primary/15 text-foreground"
                        : "border-border text-muted-foreground hover:border-primary/50 hover:text-foreground",
                    )}
                  >
                    {active && <Check className="size-3" />}#{tag}
                  </button>
                );
              })}
            </div>
          )}
          <ChipInput
            id="character-tags"
            value={customTags}
            onChange={(tags) => update((d) => ({ tags: [...d.tags.filter((t) => primarySet.has(t)), ...tags] }))}
            max={CHARACTER_TAGS_MAX - chosenPrimary.length}
            maxLength={DRAFT_LIMITS.tag}
            normalize={normalizeTag}
            prefix="#"
            placeholder="직접 입력 (예: 집착, 계약연애)"
          />
        </Field>
      </Section>

      <Section
        title="권장 대화 설정"
        description="이 캐릭터와 대화할 때 기본으로 쓰는 설정이에요. 값을 지정한 항목은 사용자가 바꿀 수 없어요."
      >
        <Field
          label="권장 모델"
          htmlFor="character-model"
          hint="대화를 시작할 때 기본으로 선택되는 AI 모델이에요. 채팅 테스트에도 이 모델이 쓰여요."
        >
          <Select value={draft.recommendedModel ?? NONE} onValueChange={(v) => update({ recommendedModel: v === NONE ? null : v })}>
            <SelectTrigger id="character-model" className="w-full data-[size=default]:h-10">
              <SelectValue placeholder="모델 선택" />
            </SelectTrigger>
            <SelectContent position="popper">
              <SelectItem value={NONE}>선택 안 함 (기본 모델)</SelectItem>
              {models.map((m) => (
                <SelectItem key={m.id} value={m.id}>
                  {m.name}
                  <span className="text-xs text-muted-foreground">{m.cost > 0 ? `${m.cost} ${POINT_NAME}` : "무료"}</span>
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="답변 길이" htmlFor="character-output" hint="답변 분량은 캐릭터 설정에 쓴 분량 지시보다 이 값(지정 안 하면 사용자 선택)을 따라요.">
            <Select
              value={draft.chatSettings.outputLevel ? String(draft.chatSettings.outputLevel) : NONE}
              onValueChange={(v) => patchChat({ outputLevel: v === NONE ? undefined : Number(v) })}
            >
              <SelectTrigger id="character-output" className="w-full data-[size=default]:h-10">
                <SelectValue />
              </SelectTrigger>
              <SelectContent position="popper">
                <SelectItem value={NONE}>지정 안 함 (사용자 선택)</SelectItem>
                {OUTPUT_LEVELS.map((l) => (
                  <SelectItem key={l.value} value={String(l.value)}>
                    {l.label}
                    <span className="text-xs text-muted-foreground">
                      {l.hint}
                      {l.billedChars > LENGTH_INCLUDED_CHARS ? ` · ${LENGTH_INCLUDED_CHARS.toLocaleString()}자 넘친 만큼 추가 차감` : ""}
                    </span>
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>
          <Field label="생각 깊이" htmlFor="character-thinking" hint="생각 기능을 지원하는 모델에서만 적용돼요.">
            <Select
              value={draft.chatSettings.thinkingLevel ?? NONE}
              onValueChange={(v) => patchChat({ thinkingLevel: v === NONE ? undefined : v })}
            >
              <SelectTrigger id="character-thinking" className="w-full data-[size=default]:h-10">
                <SelectValue />
              </SelectTrigger>
              <SelectContent position="popper">
                <SelectItem value={NONE}>지정 안 함 (사용자 선택)</SelectItem>
                {THINKING_LEVELS.map((t) => (
                  <SelectItem key={t.value} value={t.value}>
                    {t.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>
        </div>
        <ToggleRow
          id="character-story"
          title="소설 모드로 고정"
          description="지문 중심의 서술형 답변으로 대화해요. 켜면 사용자가 끌 수 없어요."
          checked={Boolean(draft.chatSettings.storyMode)}
          onChange={(v) => patchChat({ storyMode: v ? true : undefined })}
        />
      </Section>

      <Section title="음성" description="대화 중 '음성 듣기'를 누르면 이 목소리로 대사를 읽어 줘요.">
        <VoicePicker
          value={draft.voice}
          onChange={(voice) => update({ voice })}
          defaultGender={/여/.test(draft.details.gender ?? "") ? "female" : /남/.test(draft.details.gender ?? "") ? "male" : undefined}
        />
      </Section>

      <Section title="공개 설정">
        <Field label="공개 범위">
          <RadioGroup value={draft.visibility} onValueChange={(v) => update({ visibility: v as CharacterDraft["visibility"] })}>
            {VISIBILITY_OPTIONS.map((o) => (
              <Label key={o.value} htmlFor={`visibility-${o.value}`} className={optionCard}>
                <RadioGroupItem id={`visibility-${o.value}`} value={o.value} className="mt-0.5" />
                <span className="flex flex-col gap-1">
                  <span className="font-medium">{o.label}</span>
                  <span className="text-xs leading-relaxed text-muted-foreground">{o.description}</span>
                </span>
              </Label>
            ))}
          </RadioGroup>
        </Field>
        {draft.visibility !== "private" && (
          <InfoBox>
            <p className="flex items-center gap-1 font-medium text-foreground">
              <ShieldCheck className="size-3.5" /> 등록 심사 안내
            </p>
            <p className="mt-1">
              공개·링크 공개로 등록하면 운영 정책 심사를 먼저 거쳐요. 문제가 없으면 바로 승인되고 알림으로 알려 드려요. 승인 전에는
              다른 사람에게 보이지 않고, 등록한 뒤 다시 수정해 등록하면 최신 내용으로 다시 심사해요.
            </p>
            <p className="mt-1">
              미성년자로 보이는 인물의 성적 묘사, 실존 인물이나 실사와 구분하기 어려운 이미지, 저작권을 침해한 캐릭터, 혐오·모욕,
              범죄에 악용될 수 있는 내용은 등록할 수 없어요.
            </p>
          </InfoBox>
        )}

        <ToggleRow
          id="character-adult"
          title={
            <>
              성인 캐릭터 <span className="rounded bg-red-600 px-1 py-px text-[10px] font-bold text-white">19</span>
            </>
          }
          description={
            adultLocked
              ? "등록된 성인 캐릭터는 전체 이용가로 되돌릴 수 없어요. 바꿔야 한다면 운영팀에 문의해 주세요."
              : viewer.adultVerified
                ? "성인 인증을 마치고 성인 콘텐츠 보기를 켠 사용자에게만 노출돼요. 이 경우에도 콘텐츠 정책은 그대로 적용돼요. 성인 캐릭터로 등록하면 전체 이용가로 되돌릴 수 없어요."
                : "성인 인증을 마친 제작자만 성인 캐릭터를 등록할 수 있어요."
          }
          checked={adultLocked || (draft.isAdult && viewer.adultVerified)}
          disabled={adultLocked || !viewer.adultVerified}
          onChange={(v) => update({ isAdult: v })}
        />

        <ToggleRow
          id="character-exclusive"
          title={
            <>
              <Crown className="size-3.5 text-amber-400" /> 드립 온리
            </>
          }
          description={
            <>
              Drip Chat에서만 공개하는 작품으로 표시하고, 크리에이터 {STAR_NAME} 적립률이 {Math.round(exclusiveBonusRate * 100)}%p
              올라가요. 설정하면 {EXCLUSIVE_LOCK_DAYS}일 동안 해제할 수 없어요.
              {exclusive && draft.isExclusive && (
                <span className="mt-1 block text-foreground">
                  {formatDate(exclusive.since)}부터 드립 온리 ·{" "}
                  {exclusive.locked ? `${formatDate(exclusive.unlockAt)}부터 해제할 수 있어요` : "지금 해제할 수 있어요"}
                </span>
              )}
            </>
          }
          checked={draft.isExclusive}
          disabled={exclusiveLocked}
          onChange={(v) => (v ? setConfirmExclusive(true) : update({ isExclusive: false }))}
        />

        <ToggleRow
          id="character-noncommercial"
          title="비상업 작품 (2차 창작)"
          description={`팬 창작처럼 상업적으로 쓰기 어려운 캐릭터예요. 사용자는 보너스 ${POINT_NAME}이나 무료 모델로만 대화할 수 있고 대화 중 장면 이미지는 만들 수 없으며, ${STAR_NAME}는 적립되지 않아요.`}
          checked={draft.nonCommercial}
          onChange={(v) => update({ nonCommercial: v })}
        />
      </Section>

      <Section title="추가 정보">
        <Field
          label="제작자 코멘트"
          htmlFor="character-comment"
          count={draft.creatorComment.length}
          max={DRAFT_LIMITS.creatorComment}
          hint="캐릭터 프로필에 함께 보여요. 제작 의도나 재미있게 즐기는 방법을 남겨 보세요."
        >
          <Textarea
            id="character-comment"
            value={draft.creatorComment}
            maxLength={DRAFT_LIMITS.creatorComment}
            onChange={(e) => update({ creatorComment: e.target.value })}
            placeholder="예: 천천히 마음을 여는 캐릭터예요. 서두르지 말고 대화를 이어 가 보세요."
            className="min-h-24"
          />
        </Field>
      </Section>

      {onDelete && (
        <Section
          title="캐릭터 삭제"
          description="삭제하면 목록과 검색에서 사라지고 새 대화를 시작할 수 없어요. 이미 대화하던 사용자에게는 삭제된 캐릭터라고 안내돼요."
        >
          <Button type="button" variant="destructive" disabled={deleting} onClick={() => setConfirmDelete(true)} className="w-fit">
            {deleting ? <Loader2 className="animate-spin" /> : <Trash2 />}
            캐릭터 삭제
          </Button>
          <ConfirmDialog
            open={confirmDelete}
            onOpenChange={setConfirmDelete}
            title="캐릭터를 삭제할까요?"
            description="삭제한 캐릭터는 되돌릴 수 없어요."
            confirmLabel="삭제"
            destructive
            onConfirm={onDelete}
          />
        </Section>
      )}

      <ConfirmDialog
        open={confirmExclusive}
        onOpenChange={setConfirmExclusive}
        title="드립 온리로 설정할까요?"
        description={`등록(또는 수정 등록)한 날부터 ${EXCLUSIVE_LOCK_DAYS}일 동안 해제할 수 없어요. 다른 서비스에 같은 캐릭터를 공개하지 않는 것을 약속하는 설정이에요.`}
        confirmLabel="설정하기"
        onConfirm={() => update({ isExclusive: true })}
      />
      <TagRequestDialog open={tagRequestOpen} onOpenChange={setTagRequestOpen} />
    </div>
  );
}

function ToggleRow({
  id,
  title,
  description,
  checked,
  disabled,
  onChange,
}: {
  id: string;
  title: ReactNode;
  description: ReactNode;
  checked: boolean;
  disabled?: boolean;
  onChange: (value: boolean) => void;
}) {
  return (
    <div className="flex items-start justify-between gap-4 rounded-xl border border-border px-3.5 py-3">
      <div className="flex flex-col gap-1">
        <Label htmlFor={id} className="gap-1.5">
          {title}
        </Label>
        <div className="text-xs leading-relaxed text-muted-foreground">{description}</div>
      </div>
      <Switch id={id} checked={checked} disabled={disabled} onCheckedChange={onChange} />
    </div>
  );
}

function ReviewNotice({ review }: { review: EditorReview }) {
  const rejected = review.status === "rejected";
  return (
    <div
      className={cn(
        "rounded-2xl border px-4 py-3 text-sm",
        rejected ? "border-destructive/40 bg-destructive/10" : "border-amber-500/30 bg-amber-500/10",
      )}
    >
      <p className="font-semibold">{rejected ? "등록이 반려됐어요" : "등록 심사 중이에요"}</p>
      <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
        {rejected
          ? "운영 정책에 맞지 않는 내용이 있어 공개되지 않았어요. 내용을 고쳐 다시 등록하면 다시 심사해요."
          : "운영 정책 심사가 끝나면 다른 사람에게 공개되고 알림으로 알려 드려요. 심사 중에 수정해 등록하면 최신 내용으로 다시 심사해요."}
      </p>
      {review.note && <p className="mt-1.5 text-xs text-foreground/80">검토 의견: {review.note}</p>}
    </div>
  );
}
