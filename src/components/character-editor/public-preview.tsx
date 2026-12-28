"use client";

import { useState } from "react";
import { ArrowRight, X } from "lucide-react";
import { CharacterIntro } from "@/components/character/character-intro";
import { CastSection } from "@/components/character/cast-section";
import { DetailsSection } from "@/components/character/details-section";
import { ProfileGallery } from "@/components/character/profile-gallery";
import { ScenarioPicker, ScenarioScene, StartChatProvider } from "@/components/character/start-chat-panel";
import { PosterImage } from "@/components/character/poster-image";
import { WorkLead } from "@/components/character/work-lead";
import { pairingBadges } from "@/lib/pairing";
import { Badge } from "@/components/ui/badge";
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
  const tag = (t: string) => <span key={t} className="inline-flex min-h-8 max-w-full items-center">#{t}</span>;
  return (
    <section aria-label="공개 미리보기" data-track-mask className="flex h-full min-h-0 flex-col overflow-hidden bg-background lg:rounded-2xl lg:border">
      <div className="flex items-center gap-3 border-b px-3 sm:gap-4 lg:gap-2">
        {["목록과 상세", "작품 상세", "첫 장면"].map((label, index) => (
          <button
            type="button"
            key={label}
            aria-pressed={view === index}
            onClick={() => setView(index)}
            className={cn("h-12 border-b-2 text-sm font-semibold", view === index ? "border-primary text-primary" : "border-transparent text-muted-foreground hover:text-foreground")}
          >
            {label}
          </button>
        ))}
        <Button type="button" className="ml-auto" variant="ghost" size="icon-sm" aria-label="공개 미리보기 닫기" onClick={onClose}>
          <X />
        </Button>
      </div>
      <StartChatProvider key={scenes.map((s) => s.card.id).join(":") + scenarioIndex} initialIndex={scenarioIndex} roomIndexes={[]}>
        {view === 2 ? (
          <div key="scene" className="flex min-w-0 flex-col gap-5 overflow-y-auto overscroll-contain px-4 pt-3 pb-10 [overflow-wrap:anywhere] [&>*]:shrink-0">
            <ScenarioPicker cards={scenes.map((s) => s.card)} compact />
            <ScenarioScene scenarios={scenes.map((s) => s.scene)} />
          </div>
        ) : view === 1 ? (
          <div key="profile" className="flex min-w-0 flex-col gap-6 overflow-x-hidden overflow-y-auto overscroll-contain px-[19px] pt-[22px] pb-12 [overflow-wrap:anywhere] [&>*]:shrink-0">
            {/* 넓은 기기에서도 편집기 옆 패널은 좁다. 실제 상세의 모바일 첫 단과 같은 구도로 보여 준다. */}
            <div className="grid grid-cols-[min(40%,210px)_minmax(0,1fr)] gap-x-[18px]">
              <div className="work-profile-artwork col-start-1 row-span-3 row-start-1 min-w-0 self-center">
                <ProfileGallery images={galleryImages} name={name} />
              </div>
              <div className="col-start-2 flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1 self-end">
                <h2 className="min-w-0 break-words font-serif text-[25px] font-bold leading-tight tracking-tight">{name}</h2>
                <div className="flex min-w-0 flex-wrap items-center gap-1.5 text-[13px] text-muted-foreground">
                  {draft.chatSettings.game && <Badge variant="secondary">채팅 게임</Badge>}
                  {pairingBadges(card.pairing).filter(label => label !== category).map(label => <span key={label}>{label}</span>)}
                  {category && <span>{category}</span>}
                  {card.isAdult ? <Badge variant="destructive">19</Badge> : <span>전체 이용가</span>}
                  {card.isOfficial && <Badge variant="secondary">공식</Badge>}
                  {card.isExclusive && <Badge className="bg-violet-600 text-white">아른 온리</Badge>}
                </div>
              </div>
              <div className="col-start-2 flex min-h-10 min-w-0 items-center text-sm text-muted-foreground">
                <span className="line-clamp-2">{card.creatorName}</span>
              </div>
              <WorkLead name={name} tagline={tagline} description={description} quote={quote} className="work-intro-text" />
              <div className="col-span-full min-w-0">
                {card.tags.length > 0 && <div className="mt-2 flex flex-wrap gap-x-3 text-sm text-muted-foreground">
                  {card.tags.slice(0, 4).map(tag)}
                  {card.tags.length > 4 && (
                    <details className="group max-w-full open:basis-full">
                      <summary className="inline-flex min-h-8 cursor-pointer items-center font-medium text-primary">
                        <span className="group-open:hidden">태그 +{card.tags.length - 4}</span>
                        <span className="hidden group-open:inline">태그 접기</span>
                      </summary>
                      <div className="flex flex-wrap gap-x-3">{card.tags.slice(4).map(tag)}</div>
                    </details>
                  )}
                </div>}
                <ScenarioPicker cards={scenes.map((s) => s.card)} />
              </div>
            </div>
            <ScenarioScene scenarios={scenes.map((s) => s.scene)} />
            <CharacterIntro name={name} description={description} content={intro} />
            <DetailsSection name={name} details={details} creatorComment="" />
            <CastSection cast={cast} images={visibleImages} compact />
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
                    <h4 className="mt-1 font-serif text-xl font-bold tracking-tight">{name}</h4>
                    <WorkLead name={name} tagline={tagline} description={description} quote={quote}
                      className="mt-2 line-clamp-3 text-sm leading-relaxed lg:mt-2 lg:text-sm lg:leading-relaxed" />
                    <button type="button" onClick={() => setView(1)} className="mt-1 inline-flex min-h-10 items-center gap-1 text-sm font-bold text-primary">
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
