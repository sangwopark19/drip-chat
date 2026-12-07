"use client";

import { useState, useTransition } from "react";
import { ChevronLeft, ChevronRight, Clock, Download, Ellipsis, Flag, Heart, ImageIcon, Loader2, RotateCcw, ThumbsDown, Trash2, TriangleAlert } from "lucide-react";
import { toast } from "sonner";
import { deleteImages, rateImage } from "@/app/(main)/ai-image/actions";
import { AiImageNotice } from "@/components/common/ai-image-notice";
import { ReportDialog } from "@/components/common/report-dialog";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Label } from "@/components/ui/label";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Textarea } from "@/components/ui/textarea";
import { AI_IMAGE_LABEL, AI_IMAGE_NOTICE } from "@/lib/ai-image-label";
import { POINT_NAME } from "@/lib/config";
import type { BatchImage } from "@/lib/queries/images";
import { cn } from "@/lib/utils";
import { cssAspect, downloadName } from "./api";
import { IMAGE_DISLIKE_RATING, IMAGE_FEEDBACK_REASONS, IMAGE_LIKE_RATING, type ImageFeedbackCode } from "./constants";

export type ResultState =
  | { kind: "idle" }
  | { kind: "generating"; count: number; aspectRatio: string }
  | { kind: "failed"; title: string; hint: string; retry?: () => void }
  | { kind: "result"; images: BatchImage[]; aspectRatio: string };

/**
 * 「작업대」의 그림 칸: 그리는 중 자리, 실패 안내, 만든 그림(2열)과 그림마다 넣기·마음에 들어요·더 보기(저장·별로예요·신고·지우기).
 * 그림을 누르면 크게 본다.
 */
export function WorkbenchResults({
  state,
  addLabel,
  onAdd,
  onRated,
  onDeleted,
}: {
  state: ResultState;
  /** 넣기 버튼 이름 (제작 화면에서 열면 「대표 이미지로」·「에셋으로 넣기」) */
  addLabel: string;
  onAdd: (image: BatchImage) => void;
  onRated: (image: BatchImage) => void;
  onDeleted: (id: string) => void;
}) {
  const [viewer, setViewer] = useState<number | null>(null);
  const [feedbackFor, setFeedbackFor] = useState<BatchImage | null>(null);
  const [deleteFor, setDeleteFor] = useState<BatchImage | null>(null);
  const [reportId, setReportId] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  if (state.kind === "idle" || (state.kind === "result" && state.images.length === 0)) {
    return (
      <div className="flex min-h-48 flex-1 flex-col items-center justify-center gap-2 rounded-2xl border border-dashed border-border px-6 text-center">
        <ImageIcon className="size-7 text-muted-foreground" />
        <p className="text-sm text-muted-foreground">그림체와 장면을 고르고 그리면 여기에 나와요</p>
      </div>
    );
  }

  if (state.kind === "generating") {
    return (
      <div className="grid grid-cols-2 gap-2.5">
        {Array.from({ length: state.count }, (_, i) => (
          <div
            key={i}
            className="flex animate-pulse flex-col items-center justify-center gap-2 rounded-2xl border border-border bg-card text-xs text-muted-foreground"
            style={{ aspectRatio: cssAspect(state.aspectRatio) }}
          >
            <Loader2 className="size-5 animate-spin" />
            {i + 1}장째
          </div>
        ))}
      </div>
    );
  }

  if (state.kind === "failed") {
    return (
      <div className="flex min-h-48 flex-col items-center justify-center gap-2 rounded-2xl bg-card px-6 py-8 text-center">
        {state.retry ? <TriangleAlert className="size-7 text-muted-foreground" /> : <Clock className="size-7 text-muted-foreground" />}
        <p className="font-semibold">{state.title}</p>
        <p className="text-sm text-muted-foreground">{state.hint}</p>
        {state.retry && (
          <Button type="button" variant="secondary" size="sm" onClick={state.retry} className="mt-1">
            <RotateCcw /> 다시 그리기
          </Button>
        )}
      </div>
    );
  }

  const images = state.images;

  function like(image: BatchImage) {
    const liked = image.rating === IMAGE_LIKE_RATING;
    startTransition(async () => {
      const res = await rateImage({ id: image.id, rating: liked ? null : IMAGE_LIKE_RATING, feedback: null });
      if (!res.ok) return void toast.error("저장하지 못했어요. 잠시 후 다시 해 주세요");
      onRated({ ...image, rating: liked ? null : IMAGE_LIKE_RATING, feedback: "" });
      if (!liked) toast.success("마음에 든 그림으로 표시했어요");
    });
  }

  function remove(image: BatchImage) {
    startTransition(async () => {
      const res = await deleteImages([image.id]);
      if (!res.ok) return void toast.error("그림을 지우지 못했어요. 잠시 후 다시 해 주세요");
      setDeleteFor(null);
      onDeleted(image.id);
      toast.success("그림을 지웠어요");
    });
  }

  return (
    <>
      <AiImageNotice className="mb-2.5" />
      <ul className="grid grid-cols-2 gap-2.5">
        {images.map((image, index) => {
          const liked = image.rating === IMAGE_LIKE_RATING;
          return (
            <li key={image.id} className="flex min-w-0 flex-col gap-1.5">
              <button
                type="button"
                onClick={() => setViewer(index)}
                aria-label={`${index + 1}번째 그림 크게 보기`}
                className="block w-full cursor-zoom-in overflow-hidden rounded-2xl bg-muted"
                style={{ aspectRatio: cssAspect(state.aspectRatio) }}
              >
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={image.url} alt="만든 그림" className="size-full object-cover" />
              </button>
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => onAdd(image)}
                  className="h-8 min-w-0 flex-1 truncate rounded-lg bg-foreground px-2 text-xs font-semibold text-background"
                >
                  {addLabel}
                </button>
                <button
                  type="button"
                  onClick={() => like(image)}
                  disabled={pending}
                  aria-label="마음에 들어요"
                  aria-pressed={liked}
                  className={cn("flex size-8 shrink-0 items-center justify-center rounded-lg bg-secondary", liked ? "text-primary" : "text-muted-foreground")}
                >
                  <Heart className={cn("size-4", liked && "fill-current")} />
                </button>
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <button
                      type="button"
                      aria-label="더 보기"
                      className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-secondary text-muted-foreground"
                    >
                      <Ellipsis className="size-4" />
                    </button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end">
                    <DropdownMenuItem asChild>
                      {/* 파일에는 눈에 보이지 않는 표시(메타데이터)만 넣으므로, 내려받는 순간에 AI가 만든 이미지라고 글로 알린다. */}
                      <a
                        href={image.url}
                        download={downloadName(image.id, image.url)}
                        target="_blank"
                        rel="noopener"
                        onClick={() => toast.info(AI_IMAGE_NOTICE)}
                      >
                        <Download /> 내려받기
                      </a>
                    </DropdownMenuItem>
                    <DropdownMenuItem onSelect={() => setFeedbackFor(image)}>
                      <ThumbsDown /> 별로예요
                    </DropdownMenuItem>
                    <DropdownMenuItem onSelect={() => setReportId(image.id)}>
                      <Flag /> 신고
                    </DropdownMenuItem>
                    <DropdownMenuSeparator />
                    <DropdownMenuItem variant="destructive" onSelect={() => setDeleteFor(image)}>
                      <Trash2 /> 지우기
                    </DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
              </div>
            </li>
          );
        })}
      </ul>

      <ImageViewer images={images} index={viewer} onIndexChange={setViewer} />
      {feedbackFor && (
        <FeedbackDialog
          image={feedbackFor}
          onOpenChange={(open) => !open && setFeedbackFor(null)}
          onSent={(image) => {
            setFeedbackFor(null);
            onRated(image);
          }}
        />
      )}
      <Dialog open={deleteFor !== null} onOpenChange={(open) => !open && setDeleteFor(null)}>
        <DialogContent className="sm:max-w-sm" showCloseButton={false}>
          <DialogHeader>
            <DialogTitle>이 그림을 지울까요?</DialogTitle>
            <DialogDescription>지운 그림은 되돌릴 수 없고, 쓴 {POINT_NAME}은 돌려드리지 않아요.</DialogDescription>
          </DialogHeader>
          <DialogFooter className="flex-row gap-2 sm:justify-stretch">
            <Button type="button" variant="secondary" className="flex-1" onClick={() => setDeleteFor(null)}>
              그대로 두기
            </Button>
            <Button type="button" variant="destructive" className="flex-1" disabled={pending} onClick={() => deleteFor && remove(deleteFor)}>
              {pending && <Loader2 className="animate-spin" />}
              지우기
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      {reportId && <ReportDialog targetType="image" targetId={reportId} open onOpenChange={(open) => !open && setReportId(null)} />}
    </>
  );
}

/** 크게 보기: 이전·다음 그림 */
function ImageViewer({
  images,
  index,
  onIndexChange,
}: {
  images: BatchImage[];
  index: number | null;
  onIndexChange: (index: number | null) => void;
}) {
  const current = index === null ? undefined : images[index];
  const move = (step: number) => index !== null && onIndexChange((index + step + images.length) % images.length);
  return (
    <Dialog open={current !== undefined} onOpenChange={(open) => !open && onIndexChange(null)}>
      <DialogContent className="max-w-[min(92vw,56rem)] border-none bg-transparent p-0 shadow-none sm:max-w-[min(92vw,56rem)]">
        <DialogTitle className="sr-only">만든 그림</DialogTitle>
        <DialogDescription className="sr-only">만든 그림을 크게 봐요</DialogDescription>
        {current && (
          <div className="relative flex flex-col items-center justify-center gap-2">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={current.url} alt="AI가 만든 그림" className="max-h-[80dvh] w-auto rounded-xl object-contain" />
            <span className="rounded-full bg-black/60 px-2.5 py-1 text-[11px] text-white">{AI_IMAGE_LABEL}</span>
            {images.length > 1 && (
              <>
                <Button
                  type="button"
                  size="icon"
                  variant="secondary"
                  onClick={() => move(-1)}
                  aria-label="이전 그림"
                  className="absolute left-2 top-1/2 -translate-y-1/2 rounded-full bg-black/60 text-white hover:bg-black/80"
                >
                  <ChevronLeft />
                </Button>
                <Button
                  type="button"
                  size="icon"
                  variant="secondary"
                  onClick={() => move(1)}
                  aria-label="다음 그림"
                  className="absolute right-2 top-1/2 -translate-y-1/2 rounded-full bg-black/60 text-white hover:bg-black/80"
                >
                  <ChevronRight />
                </Button>
              </>
            )}
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}

/** 「별로예요」: 이유를 받아 별점 1점과 함께 남긴다 */
function FeedbackDialog({
  image,
  onOpenChange,
  onSent,
}: {
  image: BatchImage;
  onOpenChange: (open: boolean) => void;
  onSent: (image: BatchImage) => void;
}) {
  const [reason, setReason] = useState<ImageFeedbackCode | "">("");
  const [detail, setDetail] = useState("");
  const [pending, startTransition] = useTransition();

  function submit() {
    if (!reason) return;
    startTransition(async () => {
      const res = await rateImage({
        id: image.id,
        rating: IMAGE_DISLIKE_RATING,
        feedback: reason,
        detail: reason === "other" ? detail.trim() : undefined,
      });
      if (!res.ok) return void toast.error("의견을 보내지 못했어요. 잠시 후 다시 해 주세요");
      toast.success("알려 주셔서 고마워요. 더 나은 그림을 만드는 데 쓸게요");
      onSent({ ...image, rating: IMAGE_DISLIKE_RATING, feedback: reason === "other" && detail.trim() ? `other:${detail.trim()}` : reason });
    });
  }

  return (
    <Dialog open onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-sm">
        <DialogHeader>
          <DialogTitle>어떤 점이 별로였나요?</DialogTitle>
          <DialogDescription>다음 그림을 더 잘 그리는 데 참고할게요.</DialogDescription>
        </DialogHeader>
        <RadioGroup value={reason} onValueChange={(v) => setReason(v as ImageFeedbackCode)} className="gap-1">
          {IMAGE_FEEDBACK_REASONS.map((r) => (
            <Label key={r.value} className="flex cursor-pointer items-center gap-3 rounded-lg px-2 py-2.5 font-normal hover:bg-accent">
              <RadioGroupItem value={r.value} />
              {r.label}
            </Label>
          ))}
        </RadioGroup>
        {reason === "other" && (
          <Textarea value={detail} maxLength={200} onChange={(e) => setDetail(e.target.value)} placeholder="이유를 적어 주세요" className="min-h-20" />
        )}
        <DialogFooter>
          <Button type="button" onClick={submit} disabled={!reason || pending} className="w-full">
            {pending && <Loader2 className="animate-spin" />}
            보내기
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
