"use client";

import { useState, useTransition, type ReactNode } from "react";
import { ChevronLeft, ChevronRight, CircleArrowDown, Clock, Loader2, Plus, RotateCcw, Siren, Sparkles, ThumbsDown, ThumbsUp, Trash2, TriangleAlert } from "lucide-react";
import { toast } from "sonner";
import { deleteImages, rateImage } from "@/app/(main)/ai-image/actions";
import { ReportDialog } from "@/components/common/report-dialog";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Textarea } from "@/components/ui/textarea";
import { POINT_NAME } from "@/lib/config";
import type { BatchImage } from "@/lib/queries/images";
import { cn } from "@/lib/utils";
import { cssAspect, downloadName } from "./api";
import { IMAGE_DISLIKE_RATING, IMAGE_FEEDBACK_REASONS, IMAGE_LIKE_RATING, type ImageFeedbackCode } from "./constants";

export type ResultState =
  | { kind: "idle" }
  | { kind: "generating"; count: number; aspectRatio: string }
  | { kind: "failed"; title: string; hint: string; retry?: () => void }
  | { kind: "result"; images: BatchImage[] };

/**
 * 「AI로 생성된 이미지」 카드 (투킷과 같은 배치): 2열 격자, 오른쪽 위 좋아요·싫어요, 왼쪽 아래 에셋 추가·저장·삭제·신고.
 * 이미지를 누르면 크게 본다.
 */
export function ResultCard({
  state,
  onAddAsset,
  onRated,
  onDeleted,
}: {
  state: ResultState;
  onAddAsset: (image: BatchImage) => void;
  onRated: (image: BatchImage) => void;
  onDeleted: (id: string) => void;
}) {
  const [viewer, setViewer] = useState<number | null>(null);
  const [feedbackFor, setFeedbackFor] = useState<BatchImage | null>(null);
  const [deleteFor, setDeleteFor] = useState<BatchImage | null>(null);
  const [reportId, setReportId] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  const images = state.kind === "result" ? state.images : [];
  // 결과를 모두 지우면 카드도 닫는다.
  if (state.kind === "idle" || (state.kind === "result" && images.length === 0)) return null;

  function like(image: BatchImage) {
    const liked = image.rating === IMAGE_LIKE_RATING;
    startTransition(async () => {
      const res = await rateImage({ id: image.id, rating: liked ? null : IMAGE_LIKE_RATING, feedback: null });
      if (!res.ok) return void toast.error("의견을 보내지 못했어요. 잠시 후 다시 시도해 주세요");
      onRated({ ...image, rating: liked ? null : IMAGE_LIKE_RATING, feedback: "" });
      if (!liked) toast.success("소중한 의견 감사합니다.");
    });
  }

  function dislike(image: BatchImage) {
    if (image.rating === IMAGE_DISLIKE_RATING) {
      startTransition(async () => {
        const res = await rateImage({ id: image.id, rating: null, feedback: null });
        if (!res.ok) return void toast.error("의견을 보내지 못했어요. 잠시 후 다시 시도해 주세요");
        onRated({ ...image, rating: null, feedback: "" });
      });
      return;
    }
    setFeedbackFor(image);
  }

  function remove(image: BatchImage) {
    startTransition(async () => {
      const res = await deleteImages([image.id]);
      if (!res.ok) return void toast.error("이미지를 삭제하지 못했어요. 잠시 후 다시 시도해 주세요");
      setDeleteFor(null);
      onDeleted(image.id);
      toast.success("AI 생성 이미지 삭제가 완료됐어요");
    });
  }

  return (
    // 카드 폭이 좁으면(휴대폰·기록 열을 펼친 좁은 데스크톱) 1열로 둔다. 2열이면 이미지가 좁아 아래 도구 막대가 잘린다.
    <section className="@container flex w-full flex-col gap-3 rounded-lg border border-border bg-secondary p-3">
      <div className="flex w-full items-center gap-1">
        <Sparkles className="size-5 text-primary" />
        <p className="flex-1 text-sm">AI로 생성된 이미지</p>
      </div>

      {state.kind === "generating" && (
        <>
          <div className="grid grid-cols-1 gap-3 @lg:grid-cols-2">
            {Array.from({ length: state.count }, (_, i) => (
              <div
                key={i}
                className="flex animate-pulse items-center justify-center rounded-lg bg-muted"
                style={{ aspectRatio: cssAspect(state.aspectRatio) }}
              >
                <Loader2 className="size-6 animate-spin text-muted-foreground" />
              </div>
            ))}
          </div>
          <p className="text-center text-sm text-muted-foreground">AI로 이미지를 생성하고 있어요! 곧 완성해서 보여드릴게요</p>
        </>
      )}

      {state.kind === "failed" && (
        <div className="flex flex-col items-center gap-2 rounded-lg bg-muted/60 px-4 py-10 text-center">
          {state.retry ? <TriangleAlert className="size-7 text-muted-foreground" /> : <Clock className="size-7 text-muted-foreground" />}
          <p className="font-semibold">{state.title}</p>
          <p className="text-sm text-muted-foreground">{state.hint}</p>
          {state.retry && (
            <Button type="button" variant="secondary" size="sm" onClick={state.retry} className="mt-1">
              <RotateCcw /> 다시 생성하기
            </Button>
          )}
        </div>
      )}

      {images.length > 0 && (
        <div className="grid grid-cols-1 gap-3 @lg:grid-cols-2">
          {images.map((image, index) => {
            const liked = image.rating === IMAGE_LIKE_RATING;
            const disliked = image.rating === IMAGE_DISLIKE_RATING;
            return (
              <div key={image.id} className="relative overflow-hidden rounded-lg bg-muted">
                <button
                  type="button"
                  onClick={() => setViewer(index)}
                  aria-label="AI로 생성된 이미지 크게 보기"
                  className="block w-full cursor-zoom-in"
                >
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={image.url} alt="AI로 생성된 이미지" className="aspect-square w-full object-contain" />
                </button>
                <div className="absolute right-2 top-2 flex items-center gap-1 rounded-lg bg-black/70 p-1 text-white">
                  <IconButton label="좋아요" onClick={() => like(image)} disabled={pending} active={liked}>
                    <ThumbsUp className={cn("size-5", liked && "fill-current")} />
                  </IconButton>
                  <IconButton label="싫어요" onClick={() => dislike(image)} disabled={pending} active={disliked}>
                    <ThumbsDown className={cn("size-5", disliked && "fill-current")} />
                  </IconButton>
                </div>
                <div className="absolute bottom-2 left-2 flex items-center gap-2.5 rounded-lg bg-black/70 p-1 text-white">
                  <button
                    type="button"
                    onClick={() => onAddAsset(image)}
                    className="flex min-h-8 items-center gap-1.5 rounded-md px-1 text-sm font-medium active:scale-[0.95]"
                  >
                    <Plus className="size-4" /> 에셋 추가
                  </button>
                  <span className="h-4 w-px bg-white/25" />
                  <div className="flex items-center gap-1">
                    <a
                      href={image.url}
                      download={downloadName(image.id, image.url)}
                      target="_blank"
                      rel="noopener"
                      aria-label="저장"
                      className="rounded-md p-1.5 active:scale-[0.9]"
                    >
                      <CircleArrowDown className="size-5" />
                    </a>
                    <IconButton label="삭제" onClick={() => setDeleteFor(image)}>
                      <Trash2 className="size-5" />
                    </IconButton>
                    <IconButton label="신고" onClick={() => setReportId(image.id)}>
                      <Siren className="size-5" />
                    </IconButton>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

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
            <DialogTitle>AI 생성 이미지 삭제</DialogTitle>
            <DialogDescription className="whitespace-pre-line">
              {`이미지를 삭제하면 복구할 수 없으며,\n차감된 ${POINT_NAME}은 환불되지 않아요`}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter className="flex-row gap-2 sm:justify-stretch">
            <Button type="button" variant="secondary" className="flex-1" onClick={() => setDeleteFor(null)}>
              취소
            </Button>
            <Button type="button" variant="destructive" className="flex-1" disabled={pending} onClick={() => deleteFor && remove(deleteFor)}>
              {pending && <Loader2 className="animate-spin" />}
              삭제
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      {reportId && <ReportDialog targetType="image" targetId={reportId} open onOpenChange={(open) => !open && setReportId(null)} />}
    </section>
  );
}

function IconButton({
  label,
  onClick,
  disabled,
  active,
  children,
}: {
  label: string;
  onClick: () => void;
  disabled?: boolean;
  active?: boolean;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      aria-label={label}
      aria-pressed={active}
      className={cn("rounded-md p-1.5 transition-transform active:scale-[0.9] disabled:opacity-60", active && "text-primary")}
    >
      {children}
    </button>
  );
}

/** 크게 보기: 이전·다음 이미지 */
function ImageViewer({
  images,
  index,
  onIndexChange,
}: {
  images: BatchImage[];
  index: number | null;
  onIndexChange: (index: number | null) => void;
}) {
  const current = index === null ? null : images[index];
  const move = (step: number) => index !== null && onIndexChange((index + step + images.length) % images.length);
  return (
    <Dialog open={current !== null && current !== undefined} onOpenChange={(open) => !open && onIndexChange(null)}>
      <DialogContent className="max-w-[min(92vw,56rem)] border-none bg-transparent p-0 shadow-none sm:max-w-[min(92vw,56rem)]">
        <DialogTitle className="sr-only">AI로 생성된 이미지</DialogTitle>
        <DialogDescription className="sr-only">생성한 이미지를 크게 봐요</DialogDescription>
        {current && (
          <div className="relative flex items-center justify-center">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={current.url} alt="AI로 생성된 이미지" className="max-h-[86dvh] w-auto rounded-lg object-contain" />
            {images.length > 1 && (
              <>
                <Button
                  type="button"
                  size="icon"
                  variant="secondary"
                  onClick={() => move(-1)}
                  aria-label="이전 이미지"
                  className="absolute left-2 top-1/2 -translate-y-1/2 rounded-full bg-black/60 text-white hover:bg-black/80"
                >
                  <ChevronLeft />
                </Button>
                <Button
                  type="button"
                  size="icon"
                  variant="secondary"
                  onClick={() => move(1)}
                  aria-label="다음 이미지"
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

/** 싫어요 의견 보내기 */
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
      if (!res.ok) return void toast.error("의견을 보내지 못했어요. 잠시 후 다시 시도해 주세요");
      toast.success("의견 감사합니다.\n더 좋은 서비스로 보답할게요.");
      onSent({ ...image, rating: IMAGE_DISLIKE_RATING, feedback: reason === "other" && detail.trim() ? `other:${detail.trim()}` : reason });
    });
  }

  return (
    <Dialog open onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-sm">
        <DialogHeader>
          <DialogTitle>의견 보내기</DialogTitle>
          <DialogDescription>만족스럽지 않은 이유를 알려주세요</DialogDescription>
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
          <Textarea
            value={detail}
            maxLength={200}
            onChange={(e) => setDetail(e.target.value)}
            placeholder="사유를 입력해 주세요"
            className="min-h-20"
          />
        )}
        <DialogFooter>
          <Button type="button" onClick={submit} disabled={!reason || pending} className="w-full">
            {pending && <Loader2 className="animate-spin" />}
            제출
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
