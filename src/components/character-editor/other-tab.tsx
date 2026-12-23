"use client";

import { useEffect, useState } from "react";
import { ChevronRight, Crown, X } from "lucide-react";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Separator } from "@/components/ui/separator";
import { Switch } from "@/components/ui/switch";
import { CHARACTER_TAGS_MAX, POINT_NAME, STAR_NAME } from "@/lib/config";
import { pairingBadges, pairingFromTaxonomy, PAIRING_OPTIONS, tagsForPairing } from "@/lib/pairing";
import { formatDate } from "@/lib/format";
import { cn } from "@/lib/utils";
import { toast } from "sonner";
import { rofanTags, type CharacterDraft } from "@/lib/validation/character";
import { CommandsCard } from "./commands-card";
import { ConfirmDialog } from "./confirm-dialog";
import { ExclusiveNoticeDialog, ExclusiveReleaseDialog } from "./exclusive-dialogs";
import { Field } from "./field";
import { OptionButton } from "./form-parts";
import { HashtagDialog } from "./hashtag-dialog";
import { OutputConfig } from "./output-config";
import { hasProblem, type EditorCategory, type EditorModel, type EditorReview, type EditorViewer, type TabProps } from "./types";

/*
 * 6. 기타 설정 및 등록 (투킷 제작 화면 2-6): 드립 온리 → 공개 여부 → 이용 대상 → 카테고리 → 해시태그 → 권장 모델 → 권장 최대 출력량 → 단축어(아른 추가).
 * 투킷에 없는 드립챗 항목(음성·소설 모드·답변 길이·비상업·제작자 코멘트·캐릭터 삭제)은 이 화면에서 뺐다.
 */

/** 저장된 드립 온리 정보 (해제 가능일). 설정한 적이 없으면 null */
export type ExclusiveInfo = { since: string; unlockAt: string; locked: boolean } | null;

const VISIBILITY_OPTIONS: { value: Exclude<CharacterDraft["visibility"], "">; label: string }[] = [
  { value: "public", label: "공개" },
  { value: "private", label: "비공개" },
  { value: "link", label: "링크 공개" },
];

const ADULT_TOOLTIP = `- 성인 작품의 본문과 대화는 성인 인증을 마치고 성인작 보기를 켠 이용자만 이용할 수 있어요. 전체 이용가로 심사한 표지·제목·소개는 웹 홈과 상세에 공개될 수 있어요.
- 운영진의 판단에 따라 악용될 소지가 있는 민감 캐릭터는 별도 통보 없이 삭제될 수 있습니다.
- 실존 인물이나 저작권을 침해하는 민감한 캐릭터 제작은 엄격히 금지됩니다.`;

/** 모델 목록에 기본 모델 표시가 있으면 그 모델, 없으면 첫 모델 (목록은 관리자 정렬 순서) */
function defaultModelOf(models: EditorModel[]) {
  return models.find((m) => m.isDefault) ?? models[0];
}

export function OtherTab({
  draft,
  update,
  problems,
  categories,
  savedCategory,
  models,
  primaryTags,
  viewer,
  adultLocked,
  exclusive,
  exclusiveBonusRate,
  review,
  status,
  simple = false,
}: TabProps & {
  simple?: boolean;
  categories: EditorCategory[];
  savedCategory: string | null;
  models: EditorModel[];
  primaryTags: string[];
  viewer: EditorViewer;
  /** 등록된 성인 캐릭터라 성인 설정을 끌 수 없음 */
  adultLocked: boolean;
  exclusive: ExclusiveInfo;
  exclusiveBonusRate: number;
  review: EditorReview;
  /** draft | published */
  status: string;
}) {
  const [exclusiveNotice, setExclusiveNotice] = useState(false);
  const [exclusiveRelease, setExclusiveRelease] = useState(false);
  const [adultConfirm, setAdultConfirm] = useState<boolean | null>(null);
  const [hashtagOpen, setHashtagOpen] = useState(false);

  const defaultModel = defaultModelOf(models);
  const exclusiveLocked = Boolean(exclusive?.locked && draft.isExclusive);
  const isAdult = adultLocked || (draft.isAdult && viewer.adultVerified);
  const bonusPercent = Math.round(exclusiveBonusRate * 100);

  const visibility = VISIBILITY_OPTIONS.find(option => option.value === draft.visibility)?.label;
  const category = categories.find(option => option.id === draft.categoryId)?.name;
  const pairing = pairingFromTaxonomy(draft.categoryId, draft.tags);
  const genres = pairingBadges(pairing).filter(label => label !== category);
  const hasCategoryPairing = draft.categoryId === "bl" || draft.categoryId === "gl";
  const mixedGL = (draft.categoryId === "gl" || draft.tags.some(t => t.toLowerCase() === "gl")) && pairing !== "gl";
  const recommended = models.find(model => model.id === draft.recommendedModel);
  const visibilityInvalid = hasProblem(problems, "visibility");
  const categoryInvalid = hasProblem(problems, "category");
  const tagsInvalid = hasProblem(problems, "tags");
  const modelInvalid = hasProblem(problems, "recommendedModel");

  // 권장 모델은 필수다. 비어 있거나 지금 쓸 수 없는 모델이면 기본 모델을 넣는다(투킷도 기본값이 들어가 있다).
  const modelMissing = !draft.recommendedModel || !models.some((m) => m.id === draft.recommendedModel);
  useEffect(() => {
    if (!modelMissing || !defaultModel) return;
    const id = defaultModel.id;
    update((d) => (d.recommendedModel && models.some((m) => m.id === d.recommendedModel) ? {} : { recommendedModel: id }));
  }, [modelMissing, defaultModel, models, update]);

  function chooseCategory(value: string) {
    if (value === "rofan" && savedCategory) {
      const tags = rofanTags(savedCategory, draft.tags);
      if (tags.length > draft.tags.length) {
        toast.info(`기존 관계 장르를 유지하려고 #${tags[0]} 태그를 넣었어요. 아래에서 뺄 수 있어요.`);
        update({ categoryId: value, tags });
        return;
      }
    }
    update({ categoryId: value || null });
  }

  function changeExclusive(next: boolean) {
    if (next) return setExclusiveNotice(true);
    if (exclusiveLocked) return setExclusiveRelease(true);
    update({ isExclusive: false });
  }

  function chooseAdult(next: boolean) {
    if (next === isAdult) return;
    if (next && !(viewer.adultVerified && viewer.adultOpen)) return;
    if (!next && adultLocked) return;
    setAdultConfirm(next);
  }

  return (
    <div className="flex flex-col gap-8">
      {status === "published" && review.status !== "approved" && <ReviewNotice review={review} />}
      <section aria-label="등록 설정 요약" className="rounded-xl border border-border bg-card px-4 py-3">
        <h2 className="text-base font-bold">{status === "published" ? "수정 후 등록 설정" : "등록 설정"}</h2>
        <dl className="mt-2 grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-1.5 text-sm [overflow-wrap:anywhere]">
          <dt className="text-muted-foreground">공개 범위</dt>
          <dd>{visibility ?? "선택 전"} · {isAdult ? "19세 이상" : "전체 이용가"}{draft.isExclusive && " · 아른 온리"}</dd>
          <dt className="text-muted-foreground">분류</dt>
          <dd>{[category ?? "카테고리 선택 전", ...genres, ...(pairing === "none" ? ["관계 미지정"] : [])].join(" · ")}</dd>
          <dt className="text-muted-foreground">권장 모델</dt>
          <dd>{recommended?.name ?? "선택 전"}</dd>
        </dl>
      </section>

      <Field
        label={
          <>
            <Crown className="size-3.5 text-amber-400" />
            아른 온리
          </>
        }
        htmlFor="character-exclusive"
        required
        info={`아른 온리 캐릭터는 전용 배지가 표시되며,\n제작자에게 더 높은 비율로 ${STAR_NAME}이 정산됩니다 (배분율 +${bonusPercent}%p, 전체 공개 후 30일은 +5%p 더)`}
        description="캐릭터를 아른에서만 독점으로 공개하도록 설정합니다"
        action={<Switch id="character-exclusive" checked={draft.isExclusive} onCheckedChange={changeExclusive} />}
      >
        {exclusive && draft.isExclusive && (
          <p className="text-xs text-foreground/80">
            시작일 {formatDate(exclusive.since)}
            {exclusive.locked ? ` · ${formatDate(exclusive.unlockAt)}부터 해제할 수 있어요` : " · 지금 해제할 수 있어요"}
          </p>
        )}
      </Field>

      <Field label="작품 공개 여부" required>
        <div id="character-visibility" className="grid grid-cols-3 gap-2" role="group" aria-label="작품 공개 여부">
          {VISIBILITY_OPTIONS.map((o) => (
            <OptionButton
              key={o.value}
              selected={draft.visibility === o.value}
              invalid={visibilityInvalid}
              onClick={() => update({ visibility: o.value })}
            >
              {o.label}
            </OptionButton>
          ))}
        </div>
      </Field>

      {/* 사이트가 성인 콘텐츠를 숨기는 중에는 성인 캐릭터를 새로 지정할 수 없어 이용 대상 설정을 숨긴다(이미 성인인 캐릭터는 그대로 보여 준다). */}
      {(viewer.adultOpen || isAdult) && (
        <Field
          label="이용 대상 설정"
          required
          info={ADULT_TOOLTIP}
          description={"성인 캐릭터로 설정하면 전체 이용자로 변경할 수 없어요\n민감 콘텐츠로 판단 시, 운영자에 의해 상태가 변경될 수 있어요"}
        >
          <div className="grid grid-cols-2 gap-2" role="group" aria-label="이용 대상">
            <OptionButton selected={!isAdult} disabled={adultLocked} onClick={() => chooseAdult(false)}>
              전체 이용자 이용 가능
            </OptionButton>
            <OptionButton
              selected={isAdult}
              disabled={!adultLocked && !(viewer.adultVerified && viewer.adultOpen)}
              onClick={() => chooseAdult(true)}
            >
              성인 이용자만 이용 가능
            </OptionButton>
          </div>
          {adultLocked ? (
            <p className="text-xs leading-relaxed text-muted-foreground">
              {viewer.adultOpen
                ? "등록된 성인 캐릭터는 전체 이용가로 되돌릴 수 없어요. 바꿔야 한다면 운영팀에 문의해 주세요."
                : "지금은 이용 대상을 바꿀 수 없어요."}
            </p>
          ) : (
            !viewer.adultVerified && (
              <p className="text-xs leading-relaxed text-muted-foreground">성인 인증을 마친 제작자만 성인 캐릭터를 등록할 수 있어요.</p>
            )
          )}
        </Field>
      )}

      <Field label="카테고리" htmlFor="character-category" required description="캐릭터와 잘 어울리는 카테고리를 선택해 주세요">
        <Select value={draft.categoryId ?? ""} onValueChange={chooseCategory}>
          <SelectTrigger
            id="character-category"
            aria-invalid={categoryInvalid || undefined}
            className="w-full data-[size=default]:h-10"
          >
            <SelectValue placeholder="카테고리를 선택해 주세요" />
          </SelectTrigger>
          <SelectContent position="popper">
            {categories.map((c) => (
              <SelectItem key={c.id} value={c.id}>
                {c.name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </Field>

      <Field label="관계 장르" description="선택하면 아래 BL·HL·GL 태그만 바뀌어요. 관계를 정하지 않은 작품은 미지정으로 두세요.">
        <div role="group" aria-label="관계 장르" className="flex flex-wrap gap-2">
          {PAIRING_OPTIONS.map(option => {
            const next = tagsForPairing(draft.categoryId, draft.tags, option.value);
            return (
              <OptionButton key={option.value} selected={pairing === option.value} disabled={!next}
                onClick={() => {
                  if (!next || (option.value === pairing && !mixedGL)) return;
                  if (next.length > CHARACTER_TAGS_MAX) {
                    toast.error(`태그를 ${next.length - CHARACTER_TAGS_MAX}개 줄인 뒤 선택해 주세요.`);
                    return;
                  }
                  update({ tags: next });
                }}>
                {option.value === "none" ? "미지정" : option.label}
              </OptionButton>
            );
          })}
        </div>
        <div aria-live="polite" className="space-y-1 text-xs leading-relaxed text-muted-foreground">
          <p>{pairing === "none" ? "공개 후 카테고리와 소재 태그로 찾을 수 있어요." :
            `${pairingBadges(pairing).join("·")} 탭에 분류돼요. ${PAIRING_OPTIONS.find(o => o.value === pairing)?.description}`}</p>
          {hasCategoryPairing && <p>다른 관계를 고르려면 먼저 위 카테고리를 바꿔 주세요.</p>}
          {mixedGL && <p className="font-medium text-primary">GL과 BL·HL이 함께 있어요. 지금은 BL·HL 분류가 우선해요. 의도한 장르를 확인해 주세요.</p>}
          {status === "published" && <p>임시 저장하고 채팅 테스트로 먼저 확인하세요. 수정 등록하면 심사 중에 작품이 숨겨질 수 있어요.</p>}
        </div>
      </Field>

      <div className="flex flex-col gap-8">
        <Field label="해시태그" required description={`최대 ${CHARACTER_TAGS_MAX}개, 최소 1개 이상의 태그를 선택해 주세요`}>
          <button
            type="button"
            id="character-tags"
            aria-describedby={tagsInvalid ? "character-issues" : undefined}
            onClick={() => setHashtagOpen(true)}
            className={cn(
              "flex h-11 w-full items-center justify-between gap-2 rounded-lg border border-input px-3 text-left text-sm text-muted-foreground transition-colors hover:bg-input/50 dark:bg-input/30",
              tagsInvalid && "border-destructive ring-3 ring-destructive/20 dark:border-destructive/50 dark:ring-destructive/40",
            )}
          >
            해시태그를 등록해 주세요
            <ChevronRight className="size-4 shrink-0" />
          </button>
          <div className="flex items-start gap-2">
            <div className="flex min-w-0 flex-1 flex-wrap gap-1.5">
              {draft.tags.map((tag) => (
                <span
                  key={tag}
                  className="flex h-7 max-w-full items-center gap-1 rounded-full bg-secondary pl-2.5 pr-1 text-xs font-medium"
                >
                  <span className="truncate">#{tag}</span>
                  <button
                    type="button"
                    onClick={() => update((d) => ({ tags: d.tags.filter((t) => t !== tag) }))}
                    aria-label={`${tag} 삭제`}
                    className="flex size-5 items-center justify-center rounded-full text-muted-foreground hover:bg-accent hover:text-foreground"
                  >
                    <X className="size-3" />
                  </button>
                </span>
              ))}
            </div>
            <span
              className={cn(
                "shrink-0 pt-1 text-xs tabular-nums text-muted-foreground",
                draft.tags.length >= CHARACTER_TAGS_MAX && "text-primary",
              )}
            >
              {draft.tags.length}/{CHARACTER_TAGS_MAX}
            </span>
          </div>
        </Field>
        <Separator />
      </div>

      <Field label="권장 모델" htmlFor="character-model" required description="독자가 이 작품을 처음 시작할 때 권하는 모델이에요.">
        <Select value={draft.recommendedModel ?? ""} onValueChange={(v) => update({ recommendedModel: v || null })}>
          <SelectTrigger
            id="character-model"
            aria-invalid={modelInvalid || undefined}
            className="w-full data-[size=default]:h-10"
          >
            <SelectValue placeholder="권장 모델을 선택해주세요" />
          </SelectTrigger>
          <SelectContent position="popper">
            {models.map((m) => (
              <SelectItem key={m.id} value={m.id}>
                {m.name}
                {m.id === defaultModel?.id ? " (기본)" : ""}
                <span className="text-xs text-muted-foreground">{m.cost > 0 ? `${m.cost}${POINT_NAME}` : "무료"}</span>
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </Field>

      {!simple && <>
        <OutputConfig
          value={draft.chatSettings.modelConfig}
          onChange={(modelConfig) => update((d) => ({ chatSettings: { ...d.chatSettings, modelConfig } }))}
          models={models}
          recommendedModel={draft.recommendedModel}
        />

        <CommandsCard draft={draft} update={update} problems={problems} />
      </>}

      <ExclusiveNoticeDialog
        open={exclusiveNotice}
        onOpenChange={setExclusiveNotice}
        bonusRate={exclusiveBonusRate}
        onConfirm={() => update({ isExclusive: true })}
      />
      {exclusive && (
        <ExclusiveReleaseDialog open={exclusiveRelease} onOpenChange={setExclusiveRelease} unlockAt={exclusive.unlockAt} />
      )}
      <ConfirmDialog
        open={adultConfirm !== null}
        onOpenChange={(open) => !open && setAdultConfirm(null)}
        title={adultConfirm ? "성인 설정 적용" : "성인 설정 해제"}
        description={
          adultConfirm ? (
            <>
              성인 이용자 설정을 적용하면
              <br />
              본문과 대화는 성인 인증 후에만 이용할 수 있어요. 전체 이용가로 심사한 표지·제목·소개는 인증 전에도 보일 수 있어요.
              <br />
              이대로 진행할까요?
            </>
          ) : (
            <>
              성인 이용자 설정을 해제하면
              <br />
              전체 이용자에게 보여요.
              <br />
              이대로 진행할까요?
            </>
          )
        }
        confirmLabel="확인"
        onConfirm={() => adultConfirm !== null && update({ isAdult: adultConfirm })}
      />
      <HashtagDialog
        open={hashtagOpen}
        onOpenChange={setHashtagOpen}
        value={draft.tags}
        onChange={(tags) => update({ tags })}
        primaryTags={primaryTags}
      />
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
