"use client";

import { useRef, useState } from "react";
import { ArrowDown, ArrowUp, ImagePlus, Loader2, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { CHARACTER_IMAGES_MAX } from "@/lib/config";
import { DRAFT_LIMITS, newDraftId, type DraftImage } from "@/lib/validation/character";
import { InfoBox, Section } from "./field";
import type { TabProps } from "./types";
import { IMAGE_ACCEPT, emotionFromFileName, uploadImage } from "./upload";

export function AssetsTab({ draft, update }: TabProps) {
  const fileRef = useRef<HTMLInputElement>(null);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const hasMain = draft.images.length > 0;
  const remaining = CHARACTER_IMAGES_MAX - draft.images.length;
  const emotions = [...new Set(draft.images.map((i) => i.emotion.trim()).filter(Boolean))];

  async function handleFiles(fileList: FileList | null) {
    const files = Array.from(fileList ?? []);
    if (fileRef.current) fileRef.current.value = "";
    if (!files.length) return;
    const batch = files.slice(0, Math.max(remaining, 0));
    if (files.length > batch.length) {
      toast.info(`이미지는 ${CHARACTER_IMAGES_MAX}장까지 등록할 수 있어 ${batch.length}장만 올려요`);
    }
    if (!batch.length) return;
    setProgress({ done: 0, total: batch.length });
    for (const [i, file] of batch.entries()) {
      try {
        const url = await uploadImage(file);
        const image: DraftImage = { id: newDraftId(), url, emotion: emotionFromFileName(file.name) };
        update((d) => (d.images.length >= CHARACTER_IMAGES_MAX ? {} : { images: [...d.images, image] }));
      } catch (error) {
        toast.error(`${file.name}: ${error instanceof Error ? error.message : "이미지를 올리지 못했어요"}`);
      }
      setProgress({ done: i + 1, total: batch.length });
    }
    setProgress(null);
  }

  function setEmotion(index: number, emotion: string) {
    update((d) => ({ images: d.images.map((img, i) => (i === index ? { ...img, emotion } : img)) }));
  }

  /** 대표 이미지(0번)는 고정하고 추가 이미지끼리만 순서를 바꾼다. */
  function move(index: number, delta: -1 | 1) {
    update((d) => {
      const target = index + delta;
      if (index < 1 || target < 1 || target >= d.images.length) return {};
      const images = [...d.images];
      [images[index], images[target]] = [images[target], images[index]];
      return { images };
    });
  }

  function remove(index: number) {
    update((d) => ({ images: d.images.filter((_, i) => i !== index) }));
  }

  return (
    <div className="flex flex-col gap-4">
      <Section
        title="감정 이미지"
        description={`대화 중 캐릭터의 감정에 맞춰 바뀌는 이미지예요. 최대 ${CHARACTER_IMAGES_MAX}장까지 등록할 수 있어요.`}
        action={
          <span className="shrink-0 text-xs tabular-nums text-muted-foreground">
            {draft.images.length} / {CHARACTER_IMAGES_MAX}
          </span>
        }
      >
        <InfoBox>
          <p>
            AI는 답변할 때마다 아래 <b className="text-foreground">감정 라벨</b> 중 하나를 골라요. 채팅 화면에는 그 라벨과
            같은 이름의 이미지가 표시되고, 맞는 이미지가 없으면 대표 이미지가 보여요. 라벨은 &lsquo;웃음&rsquo;,
            &lsquo;당황&rsquo;, &lsquo;화남&rsquo;처럼 짧고 분명하게 지어 주세요.
          </p>
          {emotions.length > 0 && (
            <p className="mt-2 flex flex-wrap items-center gap-1">
              <span>현재 라벨:</span>
              {emotions.map((e) => (
                <span key={e} className="rounded-full bg-secondary px-2 py-0.5 text-[11px] text-foreground">
                  {e}
                </span>
              ))}
            </p>
          )}
        </InfoBox>

        {!hasMain && (
          <p className="rounded-xl bg-muted/50 px-4 py-6 text-center text-sm text-muted-foreground">
            먼저 프로필 탭에서 대표 이미지를 등록해 주세요.
          </p>
        )}

        {hasMain && (
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
            {draft.images.map((image, index) => (
              <div key={image.id} className="flex min-w-0 flex-col gap-2 rounded-xl border border-border bg-background/40 p-2">
                <div className="relative aspect-[3/4] overflow-hidden rounded-lg bg-muted">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={image.url} alt={image.emotion} loading="lazy" className="size-full object-cover" />
                  <span className="absolute left-1.5 top-1.5 rounded-md bg-black/65 px-1.5 py-0.5 text-[10px] font-semibold text-white">
                    {index === 0 ? "대표" : index}
                  </span>
                </div>
                <Input
                  value={image.emotion}
                  maxLength={DRAFT_LIMITS.emotion}
                  onChange={(e) => setEmotion(index, e.target.value)}
                  placeholder="감정 라벨"
                  aria-label={`이미지 ${index + 1} 감정 라벨`}
                  aria-invalid={!image.emotion.trim() || undefined}
                  className="h-8"
                />
                {index === 0 ? (
                  <p className="px-0.5 text-[11px] leading-snug text-muted-foreground">대표 이미지는 프로필 탭에서 바꿀 수 있어요.</p>
                ) : (
                  <div className="flex items-center justify-between">
                    <div className="flex gap-0.5">
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon-xs"
                        disabled={index <= 1}
                        onClick={() => move(index, -1)}
                        aria-label="앞으로 이동"
                      >
                        <ArrowUp />
                      </Button>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon-xs"
                        disabled={index >= draft.images.length - 1}
                        onClick={() => move(index, 1)}
                        aria-label="뒤로 이동"
                      >
                        <ArrowDown />
                      </Button>
                    </div>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon-xs"
                      onClick={() => remove(index)}
                      aria-label="이미지 삭제"
                      className="text-muted-foreground hover:text-destructive"
                    >
                      <Trash2 />
                    </Button>
                  </div>
                )}
              </div>
            ))}

            {remaining > 0 && (
              <button
                type="button"
                onClick={() => fileRef.current?.click()}
                disabled={progress !== null}
                className="flex aspect-[3/4] flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-input bg-muted/30 text-xs text-muted-foreground transition hover:border-primary/60 hover:text-foreground disabled:opacity-70"
              >
                {progress ? (
                  <>
                    <Loader2 className="size-6 animate-spin" />
                    업로드 중 {progress.done}/{progress.total}
                  </>
                ) : (
                  <>
                    <ImagePlus className="size-7" />
                    이미지 추가
                    <span className="text-[11px]">여러 장 선택 가능</span>
                  </>
                )}
              </button>
            )}
          </div>
        )}
        <input
          ref={fileRef}
          type="file"
          accept={IMAGE_ACCEPT}
          multiple
          className="hidden"
          onChange={(e) => void handleFiles(e.target.files)}
        />
        <p className="text-xs text-muted-foreground">파일 이름이 감정 라벨 기본값이 돼요. 예: 웃음.png → 웃음</p>
      </Section>
    </div>
  );
}
