"use client";

import { useState, useTransition } from "react";
import { ChevronLeft, ChevronRight, Download, Flag, ImageOff, RefreshCw, Star, ThumbsDown } from "lucide-react";
import { toast } from "sonner";
import { AiImageNotice } from "@/components/common/ai-image-notice";
import { ReportDialog } from "@/components/common/report-dialog";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { rateImage } from "@/app/(main)/chat/media-actions";
import { AI_IMAGE_NOTICE, isAiImageUrl } from "@/lib/ai-image-label";
import { IMAGE_FEEDBACK_REASONS } from "@/lib/chat/options";
import { cn } from "@/lib/utils";
import type { ImageRating } from "./types";

export type ViewerImage = {
  url: string;
  /** image_generations ID (기본 에셋이면 없음) */
  generationId?: string;
  caption?: string;
};

/** 이미지 크게 보기 + 다운로드·별점·아쉬워요·신고, 장면 이미지면 다시 만들기·메시지에서 빼기 */
export function ImageViewer({
  images,
  index,
  onIndexChange,
  onClose,
  ratings,
  onRated,
  onRegenerate,
  onRemove,
}: {
  images: ViewerImage[];
  index: number | null;
  onIndexChange: (i: number) => void;
  onClose: () => void;
  ratings: Record<string, ImageRating>;
  onRated: (generationId: string, rating: ImageRating) => void;
  onRegenerate?: () => void;
  onRemove?: () => void;
}) {
  const [reportOpen, setReportOpen] = useState(false);
  const [, startTransition] = useTransition();
  const image = index === null ? null : images[index];
  const gen = image?.generationId;
  const current = gen ? (ratings[gen] ?? { rating: null, feedback: "" }) : null;
  // 생성 기록이 있거나 AI 이미지 폴더에 저장된 그림이면 AI 생성 안내를 붙인다 (제작자가 올린 에셋은 만든 방법을 알 수 없다).
  const aiMade = Boolean(image && (gen || isAiImageUrl(image.url)));

  const save = (patch: Partial<ImageRating>) => {
    if (!gen || !current) return;
    const next = { ...current, ...patch };
    onRated(gen, next);
    startTransition(async () => {
      const res = await rateImage(gen, patch);
      if (!res.ok) {
        onRated(gen, current);
        toast.error(res.error);
      } else if (patch.feedback) toast.success("의견을 보냈어요. 더 나은 이미지를 만드는 데 쓸게요.");
    });
  };

  const download = () => {
    if (!image) return;
    // 파일에는 눈에 보이지 않는 표시(메타데이터)만 넣으므로, 내려받는 순간에 AI가 만든 이미지라고 글로 알린다.
    if (aiMade) toast.info(AI_IMAGE_NOTICE);
    const a = document.createElement("a");
    a.href = image.url;
    a.download = `drip-chat-${Date.now()}`;
    a.target = "_blank";
    a.rel = "noopener";
    document.body.appendChild(a);
    a.click();
    a.remove();
  };

  return (
    <>
      <Dialog open={image !== null} onOpenChange={(o) => !o && onClose()}>
        <DialogContent className="max-w-[min(32rem,calc(100vw-1.5rem))] gap-3 p-3 sm:p-4">
          <DialogHeader className="sr-only">
            <DialogTitle>이미지 크게 보기</DialogTitle>
            <DialogDescription>{image?.caption ?? "채팅 이미지"}</DialogDescription>
          </DialogHeader>
          {image && (
            <div className="relative">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={image.url} alt={image.caption ?? ""} className="max-h-[65dvh] w-full rounded-xl bg-muted object-contain" />
              {images.length > 1 && (
                <>
                  <Button
                    size="icon"
                    variant="secondary"
                    className="absolute top-1/2 left-2 -translate-y-1/2 rounded-full opacity-90"
                    disabled={index === 0}
                    onClick={() => onIndexChange((index ?? 0) - 1)}
                    aria-label="이전 이미지"
                  >
                    <ChevronLeft />
                  </Button>
                  <Button
                    size="icon"
                    variant="secondary"
                    className="absolute top-1/2 right-2 -translate-y-1/2 rounded-full opacity-90"
                    disabled={index === images.length - 1}
                    onClick={() => onIndexChange((index ?? 0) + 1)}
                    aria-label="다음 이미지"
                  >
                    <ChevronRight />
                  </Button>
                  <span className="absolute bottom-2 left-1/2 -translate-x-1/2 rounded-full bg-black/60 px-2 py-0.5 text-[11px] text-white">
                    {(index ?? 0) + 1} / {images.length}
                  </span>
                </>
              )}
            </div>
          )}
          {aiMade && <AiImageNotice className="justify-center" />}
          {current && (
            <div className="flex items-center justify-center gap-1" aria-label="별점">
              {[1, 2, 3, 4, 5].map((n) => (
                <button
                  key={n}
                  type="button"
                  className="rounded p-1 hover:bg-accent"
                  onClick={() => save({ rating: current.rating === n ? null : n })}
                  aria-label={`별점 ${n}점`}
                >
                  <Star className={cn("size-5", (current.rating ?? 0) >= n ? "fill-amber-400 text-amber-400" : "text-muted-foreground")} />
                </button>
              ))}
            </div>
          )}
          <div className="flex flex-wrap items-center justify-center gap-1.5">
            <Button size="sm" variant="secondary" onClick={download}>
              <Download /> 저장
            </Button>
            {current && (
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button size="sm" variant={current.feedback ? "default" : "secondary"}>
                    <ThumbsDown /> 아쉬워요
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="center">
                  <DropdownMenuLabel>어떤 점이 아쉬웠나요?</DropdownMenuLabel>
                  {IMAGE_FEEDBACK_REASONS.map((r) => (
                    <DropdownMenuItem key={r.value} onSelect={() => save({ feedback: current.feedback === r.value ? "" : r.value })}>
                      {r.label} {current.feedback === r.value && "✓"}
                    </DropdownMenuItem>
                  ))}
                </DropdownMenuContent>
              </DropdownMenu>
            )}
            {onRegenerate && (
              <Button size="sm" variant="secondary" onClick={onRegenerate}>
                <RefreshCw /> 다시 만들기
              </Button>
            )}
            {onRemove && (
              <Button size="sm" variant="secondary" onClick={onRemove}>
                <ImageOff /> 대화에서 빼기
              </Button>
            )}
            {gen && (
              <Button size="sm" variant="ghost" onClick={() => setReportOpen(true)}>
                <Flag /> 신고
              </Button>
            )}
          </div>
        </DialogContent>
      </Dialog>
      {gen && <ReportDialog targetType="image" targetId={gen} open={reportOpen} onOpenChange={setReportOpen} />}
    </>
  );
}
