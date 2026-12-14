"use client";

import { useState } from "react";
import { X } from "lucide-react";
import { CharacterIntro } from "@/components/character/character-intro";
import { CastSection } from "@/components/character/cast-section";
import { DetailsSection } from "@/components/character/details-section";
import { ProfileGallery } from "@/components/character/profile-gallery";
import { ScenarioPicker, ScenarioScene, StartChatProvider } from "@/components/character/start-chat-panel";
import { WorkLead } from "@/components/character/work-lead";
import { CoverCardContent, Pairings } from "@/components/home/home-sections";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import type { CharacterDraft } from "@/lib/validation/character";
import { publicPreviewData, type PreviewMeta } from "./public-preview-data";

export default function PublicPreview({ draft, userName, meta, scenarioIndex, onClose }: {
  draft: CharacterDraft;
  userName: string;
  meta?: PreviewMeta;
  scenarioIndex: number;
  onClose: () => void;
}) {
  const [detail, setDetail] = useState(false);
  const { card, intro, galleryImages, visibleImages, quote, details, cast, scenes } = publicPreviewData(draft, userName, meta);
  const { name, description, tagline } = card;
  return (
    <section aria-label="공개 미리보기" data-track-mask className="flex h-full min-h-0 flex-col overflow-hidden bg-background lg:rounded-2xl lg:border">
      <div className="flex items-center gap-1 border-b px-3 py-2">
        {["목록 카드", "작품 상세"].map((label, index) => (
          <button
            type="button"
            key={label}
            aria-pressed={detail === Boolean(index)}
            onClick={() => setDetail(Boolean(index))}
            className={cn("h-9 rounded-lg px-3 text-sm font-medium", detail === Boolean(index) ? "bg-primary/10 text-primary" : "text-muted-foreground hover:bg-accent")}
          >
            {label}
          </button>
        ))}
        <Button type="button" className="ml-auto" variant="ghost" size="icon-sm" aria-label="공개 미리보기 닫기" onClick={onClose}>
          <X />
        </Button>
      </div>
      <StartChatProvider key={scenes.map((s) => s.card.id).join(":") + scenarioIndex} initialIndex={scenarioIndex} roomIndexes={[]}>
        {detail ? (
          <div key="profile" className="flex min-w-0 flex-col gap-6 overflow-x-hidden overflow-y-auto overscroll-contain px-4 pt-4 pb-12 [overflow-wrap:anywhere] [&>*]:shrink-0">
            {galleryImages.length ? (
              <ProfileGallery images={galleryImages} name={name} />
            ) : (
              <div className="grid aspect-[3/4] place-items-center rounded-2xl bg-muted text-sm text-muted-foreground">대표 이미지 미입력</div>
            )}
            <div className="flex flex-col gap-3">
              <div className="flex flex-wrap items-center gap-2"><Pairings pairing={card.pairing} /></div>
              <h2 className="font-serif text-[28px] font-bold leading-tight tracking-tight lg:text-[34px]">{name}</h2>
              <WorkLead name={name} tagline={tagline} quote={quote} />
              {card.tags.length > 0 && <div className="flex flex-wrap gap-1.5">
                {card.tags.map((t) => <span key={t} className="rounded-full border border-border/80 px-2.5 py-1 text-xs text-muted-foreground">#{t}</span>)}
              </div>}
            </div>
            <ScenarioPicker cards={scenes.map((s) => s.card)} compact />
            <ScenarioScene scenarios={scenes.map((s) => s.scene)} />
            <CharacterIntro name={name} description={description} content={intro} />
            <DetailsSection name={name} details={details} creatorComment="" />
            <CastSection cast={cast} images={visibleImages} compact />
          </div>
        ) : (
          <div key="card" className="flex min-h-0 flex-col items-center gap-5 overflow-y-auto overscroll-contain p-6">
            {/* 검색 화면의 CoverGrid 한 칸과 같은 폭. 여백과 2·3·4·6열 사이 간격을 제외한다. */}
            <button
              type="button"
              aria-label="카드에서 작품 상세 보기"
              className={cn(
                "group flex shrink-0 flex-col text-left",
                "w-[calc((100vw-2.75rem)/2)] sm:w-[calc((100vw-4.5rem)/3)] md:w-[calc((100vw-5.25rem)/4)]",
                "lg:w-[calc((min(100vw-var(--sidebar-width),72rem)-9.25rem)/6)]",
              )}
              onClick={() => setDetail(true)}
            >
              <CoverCardContent c={card} />
            </button>
            <p className="text-center text-xs leading-relaxed text-muted-foreground">
              {!card.imageUrl && <>대표 이미지 미입력<br /></>}
              카드를 누르면 작품 상세와 첫 장면을 볼 수 있어요.
            </p>
          </div>
        )}
      </StartChatProvider>
    </section>
  );
}
