"use client";

import { useState } from "react";
import { ChevronDown, Undo2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { coverChoices } from "./public-preview-data";
import type { TabProps } from "./types";

type Draft = TabProps["draft"];

/** 미리보기와 프로필이 같은 되돌리기 지점을 공유한다. 대화 얼굴과 에셋 배열은 바꾸지 않는다. */
export function useCoverSelection(draft: Draft, update: TabProps["update"]) {
  const [before, setBefore] = useState<{ url: string; crop: NonNullable<Draft["imageCrops"]>["cover"]; after: string } | null>(null);
  const current = draft.coverImage || draft.images[0]?.url;
  const undo = before && before.after === draft.coverImage &&
    !draft.images.some(i => i.hidden && (i.url === before.url || i.url === before.crop?.source));

  function choose(url: string) {
    if (url === current || !coverChoices(draft).some(image => image.url === url)) return;
    const after = url === draft.images[0]?.url ? "" : url;
    setBefore(undo && before.url === after ? null : {
      url: undo ? before.url : draft.coverImage,
      crop: undo ? before.crop : draft.imageCrops?.cover,
      after,
    });
    update({ coverImage: after });
  }

  function restore() {
    if (!undo) return;
    update({ coverImage: before.url, imageCrops: { ...draft.imageCrops, cover: before.crop } });
    setBefore(null);
  }

  return { current, choose, restore: undo ? restore : null, reset: () => setBefore(null) };
}

export type CoverSelection = ReturnType<typeof useCoverSelection>;

export function CoverChoices({ draft, selection, compare }: { draft: Draft; selection: CoverSelection; compare?: boolean }) {
  const [expanded, setExpanded] = useState(false);
  const choices = coverChoices(draft);
  const { current, choose, restore } = selection;

  return (
    <section aria-label="공개 이미지로 표지 바꾸기" className="min-w-0">
      <div className="mb-2 flex min-h-9 items-center justify-between gap-2">
        <h2 className="text-lg font-bold tracking-tight">{compare ? "다른 표지로 비교" : "작품 표지"}</h2>
        {choices.length > 3 && <Button type="button" size="sm" variant="ghost" aria-expanded={expanded}
          className="mr-auto text-muted-foreground" onClick={() => setExpanded(!expanded)}>
          {expanded ? "접기" : `전체 ${choices.length}장`}
          <ChevronDown className={cn("size-4", expanded && "rotate-180")} />
        </Button>}
        {!restore && <span className="text-xs text-muted-foreground">세로 3:4</span>}
        {restore && <Button type="button" size="sm" variant="ghost" onClick={restore}>
          <Undo2 /> 되돌리기
        </Button>}
      </div>
      {choices.length > 0 && <div className={cn("flex gap-3 p-1", expanded ? "flex-wrap" : "snap-x overflow-x-auto scroll-px-1")}>
        {choices.map(({ url, emotion }) => {
          const selected = current === url;
          const main = url === draft.images[0]?.url;
          return (
            <button key={url} type="button" aria-pressed={selected}
              className="group w-[76px] shrink-0 snap-start text-center text-xs sm:w-20"
              onClick={() => choose(url)}>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img alt="" src={url} loading="lazy" className={cn("aspect-[3/4] w-full rounded-lg bg-muted object-cover", selected && "ring-2 ring-primary ring-offset-2 ring-offset-background")} />
              <span className={cn("mt-2 block truncate group-hover:text-primary", selected ? "font-bold text-primary" : "text-muted-foreground")}>
                {main ? "대표 이미지" : emotion || "공개 에셋"}
              </span>
            </button>
          );
        })}
      </div>}
      <p className="mt-1 text-[13px] leading-relaxed text-muted-foreground">
        {compare ? "선택한 표지를 편집 중인 초안에 바로 적용해요." : choices.length > 1
          ? "공개 이미지 중 하나를 고르면 목록과 상세의 첫 그림이 바뀌어요. 대화방 얼굴은 유지돼요."
          : draft.images.length ? "썸네일을 따로 넣지 않으면 대표 이미지가 표지로 보여요." : "등록하려면 먼저 대표 이미지가 필요해요."}
      </p>
    </section>
  );
}
