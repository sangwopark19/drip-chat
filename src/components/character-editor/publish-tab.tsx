"use client";

import { useState } from "react";
import { Loader2, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { CHARACTER_TAGS_MAX, POINT_NAME } from "@/lib/config";
import { DRAFT_LIMITS, normalizeTag, type CharacterDraft } from "@/lib/validation/character";
import { ChipInput } from "./chip-input";
import { ConfirmDialog } from "./confirm-dialog";
import { Field, Section } from "./field";
import type { EditorCategory, EditorModel, EditorViewer, TabProps } from "./types";

const NONE = "__none";

const TARGETS: { value: CharacterDraft["targetGender"]; label: string }[] = [
  { value: "all", label: "전체" },
  { value: "female", label: "여성향" },
  { value: "male", label: "남성향" },
];

const VISIBILITY_OPTIONS: { value: CharacterDraft["visibility"]; label: string; description: string }[] = [
  { value: "public", label: "공개", description: "누구나 목록과 검색에서 찾아 대화할 수 있어요." },
  { value: "link", label: "링크 공개", description: "목록·검색에는 보이지 않고, 링크를 아는 사람만 대화할 수 있어요." },
  { value: "private", label: "비공개", description: "나만 볼 수 있어요." },
];

const optionCard =
  "flex cursor-pointer items-start gap-2.5 rounded-xl border border-border px-3.5 py-3 font-normal transition-colors hover:bg-accent/50 has-[[data-state=checked]]:border-primary has-[[data-state=checked]]:bg-primary/10";

export function PublishTab({
  draft,
  update,
  categories,
  models,
  viewer,
  onDelete,
  deleting,
}: TabProps & {
  categories: EditorCategory[];
  models: EditorModel[];
  viewer: EditorViewer;
  /** 편집 중인 캐릭터를 삭제한다. 새 캐릭터면 undefined */
  onDelete?: () => void;
  deleting?: boolean;
}) {
  const [confirmDelete, setConfirmDelete] = useState(false);

  return (
    <div className="flex flex-col gap-4">
      <Section title="분류" description="사용자가 캐릭터를 찾을 때 쓰는 정보예요.">
        <Field label="카테고리" htmlFor="character-category">
          <Select
            value={draft.categoryId ?? NONE}
            onValueChange={(v) => update({ categoryId: v === NONE ? null : v })}
          >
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
          htmlFor="character-tags"
          count={draft.tags.length}
          max={CHARACTER_TAGS_MAX}
          hint={`Enter나 쉼표로 추가해요. 태그 하나는 ${DRAFT_LIMITS.tag}자까지예요.`}
        >
          <ChipInput
            id="character-tags"
            value={draft.tags}
            onChange={(tags) => update({ tags })}
            max={CHARACTER_TAGS_MAX}
            maxLength={DRAFT_LIMITS.tag}
            normalize={normalizeTag}
            prefix="#"
            placeholder="예: 로맨스, 일상, 판타지"
          />
        </Field>
        <Field label="타깃">
          <RadioGroup
            value={draft.targetGender}
            onValueChange={(v) => update({ targetGender: v as CharacterDraft["targetGender"] })}
            className="grid-cols-3"
          >
            {TARGETS.map((t) => (
              <Label key={t.value} htmlFor={`target-${t.value}`} className={`${optionCard} items-center`}>
                <RadioGroupItem id={`target-${t.value}`} value={t.value} />
                {t.label}
              </Label>
            ))}
          </RadioGroup>
        </Field>
      </Section>

      <Section title="공개 설정">
        <Field label="공개 범위">
          <RadioGroup
            value={draft.visibility}
            onValueChange={(v) => update({ visibility: v as CharacterDraft["visibility"] })}
          >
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
        <div className="flex items-start justify-between gap-4 rounded-xl border border-border px-3.5 py-3">
          <div className="flex flex-col gap-1">
            <Label htmlFor="character-adult" className="gap-1.5">
              성인 캐릭터
              <span className="rounded bg-red-600 px-1 py-px text-[10px] font-bold text-white">19</span>
            </Label>
            <p className="text-xs leading-relaxed text-muted-foreground">
              {viewer.adultVerified
                ? "성인 인증을 마치고 성인 콘텐츠 보기를 켠 사용자에게만 노출돼요. 이 경우에도 콘텐츠 정책은 그대로 적용돼요."
                : "성인 인증을 마친 제작자만 성인 캐릭터를 등록할 수 있어요."}
            </p>
          </div>
          <Switch
            id="character-adult"
            checked={draft.isAdult && viewer.adultVerified}
            disabled={!viewer.adultVerified}
            onCheckedChange={(v) => update({ isAdult: v })}
          />
        </div>
      </Section>

      <Section title="추가 정보">
        <Field
          label="추천 모델"
          htmlFor="character-model"
          hint="대화를 시작할 때 기본으로 선택되는 AI 모델이에요. 채팅 테스트에도 이 모델이 쓰여요."
        >
          <Select
            value={draft.recommendedModel ?? NONE}
            onValueChange={(v) => update({ recommendedModel: v === NONE ? null : v })}
          >
            <SelectTrigger id="character-model" className="w-full data-[size=default]:h-10">
              <SelectValue placeholder="모델 선택" />
            </SelectTrigger>
            <SelectContent position="popper">
              <SelectItem value={NONE}>선택 안 함 (기본 모델)</SelectItem>
              {models.map((m) => (
                <SelectItem key={m.id} value={m.id}>
                  {m.name}
                  <span className="text-xs text-muted-foreground">
                    {m.cost > 0 ? `${m.cost} ${POINT_NAME}` : "무료"}
                  </span>
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Field>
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
        <Section title="캐릭터 삭제" description="삭제하면 이 캐릭터와 나눈 모든 대화, 댓글, 좋아요가 함께 사라지고 되돌릴 수 없어요.">
          <Button
            type="button"
            variant="destructive"
            disabled={deleting}
            onClick={() => setConfirmDelete(true)}
            className="w-fit"
          >
            {deleting ? <Loader2 className="animate-spin" /> : <Trash2 />}
            캐릭터 삭제
          </Button>
          <ConfirmDialog
            open={confirmDelete}
            onOpenChange={setConfirmDelete}
            title="캐릭터를 삭제할까요?"
            description="삭제한 캐릭터는 복구할 수 없어요."
            confirmLabel="삭제"
            destructive
            onConfirm={onDelete}
          />
        </Section>
      )}
    </div>
  );
}
