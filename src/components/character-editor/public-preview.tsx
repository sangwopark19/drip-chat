"use client";

import { useState } from "react";
import { ArrowRight, X } from "lucide-react";
import { CharacterIntro } from "@/components/character/character-intro";
import { CastSection } from "@/components/character/cast-section";
import { DetailsSection } from "@/components/character/details-section";
import { FirstScene } from "@/components/character/first-scene";
import { StartChatProvider } from "@/components/character/start-chat-panel";
import { PosterImage } from "@/components/character/poster-image";
import { WorkBadges } from "@/components/character/work-badges";
import { WorkCover, WorkGallery, WorkThumbs } from "@/components/character/work-gallery";
import { WorkTags } from "@/components/character/work-tags";
import { cardLine } from "@/lib/character-intro";
import { pairingBadges } from "@/lib/pairing";
import { CoverCardContent } from "@/components/home/home-sections";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import type { CharacterDraft } from "@/lib/validation/character";
import { CoverChoices, type CoverSelection } from "./cover-choices";
import { publicPreviewData, type PreviewMeta } from "./public-preview-data";

export default function PublicPreview({ draft, selection, userName, meta, category, scenarioIndex, onClose }: {
  draft: CharacterDraft;
  selection: CoverSelection;
  userName: string;
  meta?: PreviewMeta;
  category?: string;
  scenarioIndex: number;
  onClose: () => void;
}) {
  const [view, setView] = useState(0);
  const { card, intro, galleryImages, visibleImages, quote, details, cast, scenes } = publicPreviewData(draft, userName, meta);
  const { name, description, tagline } = card;
  // 실제 상세와 같은 한 줄
  const line = cardLine({ name, tagline, description }) || (quote && `“${quote}”`);
  return (
    <section aria-label="공개 미리보기" data-track-mask className="flex h-full min-h-0 flex-col overflow-hidden bg-background lg:rounded-2xl lg:border">
      <div className="flex items-center gap-3 border-b px-3 sm:gap-4 lg:gap-2">
        {["목록과 상세", "작품 상세", "첫 장면"].map((label, index) => (
          <button
            type="button"
            key={label}
            aria-pressed={view === index}
            onClick={() => setView(index)}
            className={cn("h-12 min-w-11 border-b-2 text-sm font-semibold", view === index ? "border-primary text-primary" : "border-transparent text-muted-foreground hover:text-foreground")}
          >
            {label}
          </button>
        ))}
        <Button type="button" className="-mr-2 ml-auto lg:mr-0" variant="ghost" size="icon-lg" aria-label="공개 미리보기 닫기" onClick={onClose}>
          <X />
        </Button>
      </div>
      <StartChatProvider key={scenes.map((s) => s.id).join(":") + scenarioIndex} initialIndex={scenarioIndex} roomIndexes={[]}>
        {view === 2 ? (
          <div key="scene" className="flex min-w-0 flex-col gap-5 overflow-y-auto overscroll-contain px-4 pt-3 pb-10 [overflow-wrap:anywhere] [&>*]:shrink-0">
            <FirstScene scenes={scenes} />
          </div>
        ) : view === 1 ? (
          <div key="profile" className="min-w-0 overflow-x-hidden overflow-y-auto overscroll-contain px-[var(--catalog-gutter)] pb-12 [overflow-wrap:anywhere]">
            {/* 넓은 기기에서도 편집기 옆 패널은 좁다. 실제 상세의 휴대폰 배치와 같은 순서로 보여 준다. */}
            <WorkGallery images={galleryImages} name={name}>
              <WorkCover className="-mx-[var(--catalog-gutter)] w-[calc(100%+2*var(--catalog-gutter))]">
                <div aria-hidden className="pointer-events-none absolute inset-0 bg-[linear-gradient(to_top,var(--background),color-mix(in_srgb,var(--background)_62%,transparent)_9%,transparent_24%)]" />
              </WorkCover>
              <div className="relative -mt-[1.875rem] flex min-w-0 flex-col">
                <WorkBadges links={false} work={{ ...card, category: category ? { name: category } : null, game: Boolean(draft.chatSettings.game) }} />
                <h2 className="mt-1.5 text-[1.75rem] leading-tight font-bold break-words">{name}</h2>
                {line && <p className="work-intro-text mt-1.5 line-clamp-3 font-serif text-story text-pretty text-muted-foreground">{line}</p>}
                <WorkThumbs className="mt-3" />
                <div className="mt-7 flex min-w-0 flex-col gap-8">
                  <FirstScene scenes={scenes} />
                  <div className="flex min-w-0 flex-col gap-4">
                    <CharacterIntro title="소개" name={name} description={description} content={intro} />
                    <WorkTags links={false} tags={card.tags} />
                    <DetailsSection name={name} details={details} creatorComment="" />
                    <CastSection cast={cast} images={visibleImages} compact />
                    <p className="text-sm font-semibold">{card.creatorName}</p>
                  </div>
                </div>
              </div>
            </WorkGallery>
          </div>
        ) : (
          <div key="card" className="min-h-0 overflow-x-hidden overflow-y-auto overscroll-contain px-4 pt-5 pb-10">
            <div className="mx-auto grid max-w-[452px] grid-cols-[46%_minmax(0,1fr)] items-start gap-3 lg:grid-cols-1 lg:gap-5">
              <div className="min-w-0">
                <h3 className="mb-3 text-sm font-bold lg:text-center">작품 목록</h3>
                {/* 실제 홈의 열 너비·거터·간격을 쓴다. 한 행에서 카드 하나만 중앙에 보인다. */}
                <div className="flex w-full justify-center overflow-clip py-1">
                  <div className="w-screen shrink-0">
                    <div className="catalog-width">
                      <div className="poster-shelf justify-center">
                        <button type="button" aria-label="카드에서 작품 상세 보기"
                          className="group flex flex-col rounded-[var(--poster-radius)] text-left"
                          onClick={() => setView(1)}>
                          <CoverCardContent c={card} />
                        </button>
                      </div>
                    </div>
                  </div>
                </div>
                {!card.imageUrl && <p className="mt-2 text-xs text-muted-foreground">대표 이미지 미입력</p>}
              </div>
              <div className="min-w-0 lg:border-t lg:pt-4">
                <h3 className="mb-3 text-sm font-bold">상세 첫 화면</h3>
                <div className="lg:flex lg:items-start lg:gap-3">
                  <div className="relative aspect-[3/4] w-full shrink-0 overflow-hidden rounded-[var(--poster-radius)] bg-muted lg:w-[35%]">
                    <PosterImage src={card.imageUrl} />
                  </div>
                  <div className="mt-2 min-w-0 [overflow-wrap:anywhere] lg:mt-0">
                    <p className="line-clamp-2 text-xs font-medium text-primary">{[...pairingBadges(card.pairing), card.creatorName].filter(Boolean).join(" · ")}</p>
                    <h4 className="mt-1 text-xl font-bold tracking-tight">{name}</h4>
                    {line && <p className="mt-2 line-clamp-3 font-serif text-sm leading-relaxed text-muted-foreground">{line}</p>}
                    <button type="button" onClick={() => setView(1)} className="mt-1 inline-flex min-h-11 items-center gap-1 text-sm font-bold text-primary">
                      상세 보기 <ArrowRight className="size-4" />
                    </button>
                  </div>
                </div>
              </div>
            </div>
            {draft.images.length > 1 && <div className="mt-5 border-t pt-3 lg:hidden">
              <CoverChoices draft={draft} selection={selection} compare />
            </div>}
          </div>
        )}
      </StartChatProvider>
    </section>
  );
}
