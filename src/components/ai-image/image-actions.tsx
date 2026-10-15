"use client";

import { useState, useTransition } from "react";
import { Download, Flag, ImagePlus, Loader2, Star, UserRoundCheck } from "lucide-react";
import { toast } from "sonner";
import { addImagesToCharacter, rateImage } from "@/app/(main)/ai-image/actions";
import { EMOTION_PRESETS, SITUATION_PRESETS } from "@/components/character-editor/emotion-presets";
import { ReportDialog } from "@/components/common/report-dialog";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { CHARACTER_IMAGES_MAX } from "@/lib/config";
import { cn } from "@/lib/utils";
import { DRAFT_LIMITS } from "@/lib/validation/character";
import { downloadName } from "./api";
import { IMAGE_FEEDBACK_REASONS, type ImageFeedbackCode } from "./constants";
import { ChipButton } from "./options";
import type { ResultImage, StudioCharacter } from "./types";

const QUICK_LABELS = [...EMOTION_PRESETS.slice(0, 16), ...SITUATION_PRESETS.slice(0, 4)];

/** 생성 이미지를 내 캐릭터 에셋(또는 대표 이미지)으로 넣는 다이얼로그 */
export function AddToCharacterDialog({
  open,
  onOpenChange,
  imageIds,
  isAdult,
  characters,
  mode,
  defaultCharacterId,
  onDone,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  imageIds: string[];
  /** 고른 이미지 중 성인 이미지가 있는지 */
  isAdult: boolean;
  characters: StudioCharacter[];
  mode: "asset" | "main";
  defaultCharacterId?: string | null;
  onDone?: (characterId: string) => void;
}) {
  const choices = characters.filter((c) => !isAdult || c.isAdult);
  const [characterId, setCharacterId] = useState<string>(() =>
    defaultCharacterId && choices.some((c) => c.id === defaultCharacterId) ? defaultCharacterId : (choices[0]?.id ?? ""),
  );
  const [emotion, setEmotion] = useState("");
  const [hidden, setHidden] = useState(false);
  const [pending, startTransition] = useTransition();
  const selected = choices.find((c) => c.id === characterId);
  const full = selected ? selected.imageCount + imageIds.length > CHARACTER_IMAGES_MAX : false;

  function submit() {
    if (!characterId) return void toast.error("캐릭터를 선택하세요");
    if (mode === "asset" && !emotion.trim()) return void toast.error("감정·상황 라벨을 입력하세요");
    startTransition(async () => {
      const res = await addImagesToCharacter({
        generationIds: mode === "main" ? imageIds.slice(0, 1) : imageIds,
        characterId,
        emotion: mode === "main" ? "기본" : emotion.trim(),
        asMain: mode === "main",
        hidden: mode === "asset" ? hidden : false,
      });
      if (!res.ok) return void toast.error(res.error);
      toast.success(mode === "main" ? "대표 이미지로 설정했어요" : `에셋 ${res.data.added}장을 추가했어요`);
      onOpenChange(false);
      onDone?.(characterId);
    });
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{mode === "main" ? "대표 이미지로 설정" : "캐릭터 에셋에 추가"}</DialogTitle>
          <DialogDescription>
            {mode === "main"
              ? "고른 캐릭터의 대표 이미지(첫 번째 이미지)로 넣어요. 기존 대표 이미지는 에셋으로 남아요."
              : `이미지 ${imageIds.length}장을 감정·상황 이미지로 추가해요.`}
          </DialogDescription>
        </DialogHeader>
        {choices.length === 0 ? (
          <p className="rounded-xl bg-muted/50 px-4 py-6 text-center text-sm text-muted-foreground">
            {isAdult ? "성인 이미지는 성인 캐릭터에만 넣을 수 있어요." : "먼저 캐릭터를 만들어 주세요."}
          </p>
        ) : (
          <div className="flex flex-col gap-4">
            <div className="flex flex-col gap-2">
              <Label htmlFor="add-character">캐릭터</Label>
              <Select value={characterId} onValueChange={setCharacterId}>
                <SelectTrigger id="add-character" className="w-full data-[size=default]:h-10">
                  <SelectValue placeholder="캐릭터 선택" />
                </SelectTrigger>
                <SelectContent position="popper">
                  {choices.map((c) => (
                    <SelectItem key={c.id} value={c.id}>
                      <span className="truncate">{c.name.trim() || "이름 없는 캐릭터"}</span>
                      <span className="text-xs text-muted-foreground">
                        {c.imageCount}/{CHARACTER_IMAGES_MAX}
                      </span>
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              {full && <p className="text-xs text-destructive">에셋은 {CHARACTER_IMAGES_MAX}장까지 넣을 수 있어요.</p>}
            </div>
            {mode === "asset" && (
              <>
                <div className="flex flex-col gap-2">
                  <Label htmlFor="add-emotion">감정·상황 라벨</Label>
                  <Input
                    id="add-emotion"
                    value={emotion}
                    maxLength={DRAFT_LIMITS.emotion}
                    onChange={(e) => setEmotion(e.target.value)}
                    placeholder="예: 미소, 당황, 비 오는 날"
                    className="h-10"
                  />
                  <div className="flex flex-wrap gap-1">
                    {QUICK_LABELS.map((label) => (
                      <ChipButton key={label} active={emotion === label} onClick={() => setEmotion(label)} className="h-7 px-2.5">
                        {label}
                      </ChipButton>
                    ))}
                  </div>
                </div>
                <Label className="flex cursor-pointer items-start gap-2.5 rounded-xl border border-border px-3 py-2.5 font-normal">
                  <Checkbox checked={hidden} onCheckedChange={(v) => setHidden(v === true)} className="mt-0.5" />
                  <span className="flex flex-col gap-0.5">
                    <span className="text-sm">비공개 에셋으로 추가</span>
                    <span className="text-xs text-muted-foreground">프로필에는 보이지 않고, 대화 중 등장하면 그 채팅방에서 해금돼요.</span>
                  </span>
                </Label>
              </>
            )}
          </div>
        )}
        <DialogFooter>
          <Button type="button" variant="ghost" onClick={() => onOpenChange(false)}>
            취소
          </Button>
          <Button type="button" onClick={submit} disabled={pending || !choices.length || full}>
            {pending && <Loader2 className="animate-spin" />}
            {mode === "main" ? "대표로 설정" : "추가"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** 별점과 아쉬워요 사유 */
export function ImageRating({ image, onSaved }: { image: ResultImage; onSaved?: (rating: number | null, feedback: string) => void }) {
  const [rating, setRating] = useState<number | null>(image.rating);
  const [feedback, setFeedback] = useState(image.feedback.startsWith("other:") ? "other" : image.feedback);
  const [detail, setDetail] = useState(image.feedback.startsWith("other:") ? image.feedback.slice(6) : "");
  const [pending, startTransition] = useTransition();

  function save(nextRating: number | null, nextFeedback?: ImageFeedbackCode | null) {
    startTransition(async () => {
      const res = await rateImage({
        id: image.id,
        rating: nextRating,
        ...(nextFeedback !== undefined ? { feedback: nextFeedback, detail: nextFeedback === "other" ? detail : undefined } : {}),
      });
      if (!res.ok) return void toast.error(res.error);
      onSaved?.(nextRating, nextFeedback ?? feedback);
      if (nextFeedback !== undefined) toast.success("의견을 보냈어요. 더 좋은 이미지를 만드는 데 쓸게요");
    });
  }

  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-center gap-2">
        <span className="text-xs text-muted-foreground">이미지는 어땠나요?</span>
        <div className="flex" role="radiogroup" aria-label="별점">
          {[1, 2, 3, 4, 5].map((n) => (
            <button
              key={n}
              type="button"
              role="radio"
              aria-checked={rating === n}
              aria-label={`${n}점`}
              disabled={pending}
              onClick={() => {
                const next = rating === n ? null : n;
                setRating(next);
                save(next);
              }}
              className="p-0.5"
            >
              <Star className={cn("size-5", rating && n <= rating ? "fill-amber-400 text-amber-400" : "text-muted-foreground/50")} />
            </button>
          ))}
        </div>
        {pending && <Loader2 className="size-3.5 animate-spin text-muted-foreground" />}
      </div>
      {rating !== null && rating <= 3 && (
        <div className="flex flex-col gap-2 rounded-xl bg-muted/40 p-2.5">
          <span className="text-xs text-muted-foreground">어떤 점이 아쉬웠나요?</span>
          <div className="flex flex-wrap gap-1">
            {IMAGE_FEEDBACK_REASONS.map((r) => (
              <ChipButton
                key={r.value}
                active={feedback === r.value}
                disabled={pending}
                onClick={() => {
                  setFeedback(r.value);
                  if (r.value !== "other") save(rating, r.value);
                }}
                className="h-7 px-2.5"
              >
                {r.label}
              </ChipButton>
            ))}
          </div>
          {feedback === "other" && (
            <div className="flex gap-1.5">
              <Input
                value={detail}
                maxLength={200}
                onChange={(e) => setDetail(e.target.value)}
                placeholder="아쉬운 점을 알려 주세요"
                className="h-8 text-xs"
              />
              <Button type="button" size="sm" variant="secondary" disabled={pending} onClick={() => save(rating, "other")}>
                보내기
              </Button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

/** 다운로드·에셋 추가·대표 이미지·신고 버튼 묶음 */
export function ImageActionBar({
  image,
  characters,
  defaultCharacterId,
  onAdded,
}: {
  image: ResultImage;
  characters: StudioCharacter[];
  defaultCharacterId?: string | null;
  onAdded?: (characterId: string) => void;
}) {
  const [dialog, setDialog] = useState<"asset" | "main" | null>(null);
  const [reportOpen, setReportOpen] = useState(false);
  return (
    <div className="flex flex-wrap gap-1.5">
      <Button asChild variant="outline" size="sm">
        <a href={image.url} download={downloadName(image.id, image.url)} target="_blank" rel="noopener">
          <Download /> 저장
        </a>
      </Button>
      <Button type="button" variant="outline" size="sm" onClick={() => setDialog("asset")}>
        <ImagePlus /> 에셋에 추가
      </Button>
      <Button type="button" variant="outline" size="sm" onClick={() => setDialog("main")}>
        <UserRoundCheck /> 대표 이미지로
      </Button>
      <Button type="button" variant="ghost" size="sm" onClick={() => setReportOpen(true)} className="text-muted-foreground">
        <Flag /> 신고
      </Button>
      {dialog && (
        <AddToCharacterDialog
          key={`${dialog}-${image.id}`}
          open
          onOpenChange={(open) => !open && setDialog(null)}
          imageIds={[image.id]}
          isAdult={image.isAdult}
          characters={characters}
          mode={dialog}
          defaultCharacterId={defaultCharacterId}
          onDone={onAdded}
        />
      )}
      <ReportDialog targetType="image" targetId={image.id} open={reportOpen} onOpenChange={setReportOpen} />
    </div>
  );
}
