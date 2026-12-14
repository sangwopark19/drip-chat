"use client";

import { QUOTE_MAX, QUOTE_MIN } from "@/lib/home-quote";
import { cardBlurb } from "@/lib/character-intro";
import { CHARACTER_DESCRIPTION_MAX, CHARACTER_NAME_MAX, CHARACTER_TAGLINE_MAX } from "@/lib/config";
import { AiGenerateButton } from "./ai-generate-button";
import { CoverImageField } from "./cover-image-field";
import { BoxedTextarea, boxedInputClass, InfoTip, InputBox, RequiredMark } from "./field";
import { MainImageField } from "./main-image-field";
import { hasProblem, type EditorImageConfig, type TabProps } from "./types";

/** 대표 대사를 고르는 규칙. lib/home-quote.ts의 openingLine과 같은 순서·길이 기준이다 */
const QUOTE_RULE = [
  "대표 대사는 이 순서로 골라요.",
  "1. 캐릭터 소개 안에서 따옴표(\"…\", '…', 「…」, 『…』)로 묶은 말 중 처음 나오는 것",
  "2. 없으면 시작 설정 1번 첫 대사의 큰따옴표(\"…\", 「…」, 『…』) 대사",
  "",
  `${QUOTE_MIN}자보다 짧은 말과 {{user}}가 든 말은 건너뛰어요. ${QUOTE_MAX}자가 넘으면 앞 문장부터 ${QUOTE_MAX}자 안에 들어가는 만큼만 보여요.`,
].join("\n");

/** 1. 프로필: 대표 이미지·썸네일 + 이름·한 줄 소개·캐릭터 소개 카드 + 목록 카드 미리보기 */
export function ProfileTab({
  draft,
  update,
  problems,
  imageConfig,
  characterId,
}: TabProps & { imageConfig: EditorImageConfig; characterId?: string }) {
  return (
    <div className="flex flex-col gap-6">
      <MainImageField draft={draft} update={update} problems={problems} imageConfig={imageConfig} characterId={characterId} />
      <CoverImageField draft={draft} update={update} problems={problems} imageConfig={imageConfig} characterId={characterId} />

      <div className="flex flex-col gap-5 rounded-2xl border border-border bg-card/60 p-4">
        <div className="flex flex-col gap-2">
          <div className="flex flex-col gap-1">
            <label htmlFor="character-name" className="flex items-center gap-1 text-[15px] font-semibold">
              이름
              <RequiredMark />
            </label>
            <p className="text-xs text-muted-foreground">특수문자, 이모지를 포함할 수 있어요</p>
          </div>
          <InputBox count={draft.name.length} max={CHARACTER_NAME_MAX} invalid={hasProblem(problems, "name")}>
            <input
              id="character-name"
              value={draft.name}
              maxLength={CHARACTER_NAME_MAX}
              onChange={(e) => update({ name: e.target.value })}
              placeholder="캐릭터의 이름을 입력해 주세요"
              aria-invalid={hasProblem(problems, "name") || undefined}
              className={boxedInputClass()}
            />
          </InputBox>
        </div>

        <div className="flex flex-col gap-2">
          <div className="flex flex-col gap-1">
            <label htmlFor="character-tagline" className="text-[15px] font-semibold">
              한 줄 소개 (선택)
            </label>
            <p className="text-xs leading-relaxed text-muted-foreground">
              목록·검색·공유 미리보기와 상세 이름 아래에 보여요. 비워 두면 목록에는 캐릭터 소개 앞부분이 보여요.
            </p>
          </div>
          <InputBox count={draft.tagline.length} max={CHARACTER_TAGLINE_MAX} invalid={hasProblem(problems, "tagline")}>
            <input
              id="character-tagline"
              value={draft.tagline}
              maxLength={CHARACTER_TAGLINE_MAX}
              onChange={(e) => update({ tagline: e.target.value })}
              placeholder="예) 계약 결혼 3년 차, 무심하던 남편이 갑자기 다정해졌다"
              aria-invalid={hasProblem(problems, "tagline") || undefined}
              className={boxedInputClass()}
            />
          </InputBox>
        </div>

        <div className="flex flex-col gap-2">
          <span className="flex items-center gap-1">
            <label htmlFor="character-description" className="flex items-center gap-1 text-[15px] font-semibold">
              캐릭터 소개
              <RequiredMark />
            </label>
            <InfoTip>{"내용에 {{char}}를 쓰면 캐릭터의 이름으로 {{user}}를 쓰면 유저의 이름으로 대체됩니다."}</InfoTip>
          </span>
          <p className="text-xs leading-relaxed text-muted-foreground">
            대표 대사는 한 줄 소개와 별개예요. 따옴표로 묶은 대사가 상세와 홈 대사 카드에 보여요.
            <InfoTip label="대표 대사 고르는 규칙" className="-my-1 ml-0.5 align-middle">
              {QUOTE_RULE}
            </InfoTip>
          </p>
          <InputBox count={draft.description.length} max={CHARACTER_DESCRIPTION_MAX} invalid={hasProblem(problems, "description")}>
            <BoxedTextarea
              id="character-description"
              value={draft.description}
              maxLength={CHARACTER_DESCRIPTION_MAX}
              onChange={(e) => update({ description: e.target.value })}
              placeholder="캐릭터에 대한 소개를 간단하게 입력해 주세요"
              aria-invalid={hasProblem(problems, "description") || undefined}
              className="min-h-32"
            />
          </InputBox>
        </div>

        <div className="flex justify-end">
          <AiGenerateButton
            kind="profile"
            draft={draft}
            successMessage="이름과 소개를 자동 생성했어요"
            onResult={({ name, description }) => {
              update({
                ...(name ? { name: name.slice(0, CHARACTER_NAME_MAX) } : {}),
                ...(description ? { description: description.slice(0, CHARACTER_DESCRIPTION_MAX) } : {}),
              });
            }}
          />
        </div>
      </div>

      <CardPreview draft={draft} />
    </div>
  );
}

/** 목록 카드 미리보기: 썸네일(없으면 대표 이미지)·이름·한 줄 소개(없으면 소개 앞부분)를 목록 카드와 같은 크기로 보여 준다 */
function CardPreview({ draft }: { draft: TabProps["draft"] }) {
  const image = draft.coverImage || draft.images[0]?.url;
  const name = draft.name.trim() || "캐릭터 이름";
  const blurb = cardBlurb({ name, description: draft.description, tagline: draft.tagline }).trim();
  return (
    <div className="flex flex-col gap-2">
      <span className="text-[15px] font-semibold">목록에서 이렇게 보여요</span>
      <div className="flex items-start gap-4 rounded-2xl border border-border bg-card/60 p-4">
        <div className="w-[148px] shrink-0">
          <div className="aspect-[3/4] overflow-hidden rounded-xl border border-black/5 bg-muted shadow-sm">
            {image && (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={image} alt="" className="size-full object-cover" />
            )}
          </div>
          <p className="mt-2.5 truncate font-serif text-sm font-bold">{name}</p>
          <p className="mt-1 line-clamp-2 min-h-[2lh] text-xs leading-snug text-muted-foreground">{blurb || "한 줄 소개나 캐릭터 소개가 여기에 보여요"}</p>
        </div>
        <p className="text-xs leading-relaxed text-muted-foreground">
          휴대폰 목록에서는 두 줄까지만 보여요. 첫 줄에 인물의 관계나 시작 상황을 담아 보세요.
        </p>
      </div>
    </div>
  );
}
