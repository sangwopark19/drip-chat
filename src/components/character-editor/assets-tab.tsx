"use client";

import { useMemo, useRef, useState } from "react";
import { ArrowDown, ArrowUp, Crown, Eye, EyeOff, ImagePlus, Library, ListChecks, Loader2, Sparkles, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { IMAGE_CODE_MAX, IMAGE_CODE_RE } from "@/lib/chat-markdown";
import { CHARACTER_IMAGES_MAX } from "@/lib/config";
import { cn } from "@/lib/utils";
import { DRAFT_LIMITS, newDraftId, type DraftImage } from "@/lib/validation/character";
import { AiImageDialog, type AiImagePick } from "./ai-image-dialog";
import { AiLibraryDialog } from "./ai-library-dialog";
import { EmotionDrawer } from "./emotion-drawer";
import { InfoBox, Section } from "./field";
import { promoteToMain } from "./main-image";
import type { EditorImageConfig, TabProps } from "./types";
import { IMAGE_ACCEPT, emotionFromFileName, uploadImage } from "./upload";

export function AssetsTab({
  draft,
  update,
  imageConfig,
  characterId,
}: TabProps & { imageConfig: EditorImageConfig; characterId?: string }) {
  const fileRef = useRef<HTMLInputElement>(null);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [drawerIndex, setDrawerIndex] = useState<number | null>(null);
  const [aiOpen, setAiOpen] = useState(false);
  const [libraryOpen, setLibraryOpen] = useState(false);
  const hasMain = draft.images.length > 0;
  const remaining = CHARACTER_IMAGES_MAX - draft.images.length;
  const emotions = useMemo(() => [...new Set(draft.images.map((i) => i.emotion.trim()).filter(Boolean))], [draft.images]);
  const hiddenCount = draft.images.filter((i, idx) => idx > 0 && i.hidden).length;
  // 형식이 틀렸거나 다른 이미지와 겹치는 코드 (저장할 때도 같은 규칙으로 막는다)
  const badCodes = useMemo(() => {
    const seen = new Set<string>();
    const bad = new Set<number>();
    draft.images.forEach((image, index) => {
      const code = image.code?.trim().toLowerCase();
      if (!code) return;
      if (!IMAGE_CODE_RE.test(code) || seen.has(code)) bad.add(index);
      seen.add(code);
    });
    return bad;
  }, [draft.images]);
  const publicCount = draft.images.length - hiddenCount;

  function append(images: DraftImage[]) {
    update((d) => {
      const room = CHARACTER_IMAGES_MAX - d.images.length;
      return room > 0 ? { images: [...d.images, ...images.slice(0, room)] } : {};
    });
  }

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
        append([{ id: newDraftId(), url, emotion: emotionFromFileName(file.name) }]);
      } catch (error) {
        toast.error(`${file.name}: ${error instanceof Error ? error.message : "이미지를 올리지 못했어요"}`);
      }
      setProgress({ done: i + 1, total: batch.length });
    }
    setProgress(null);
  }

  function addPicks(picks: AiImagePick[]) {
    append(picks.map((p) => ({ id: newDraftId(), url: p.url, emotion: p.emotion, ...(p.hidden ? { hidden: true } : {}) })));
    toast.success(`에셋 ${picks.length}장을 넣었어요. 저장해야 반영돼요`);
  }

  function addFromLibrary(urls: string[]) {
    append(urls.map((url) => ({ id: newDraftId(), url, emotion: "기본" })));
    toast.success(`${urls.length}장을 가져왔어요. 감정·상황 라벨을 정해 주세요`);
  }

  function patchImage(index: number, patch: Partial<DraftImage>) {
    update((d) => ({ images: d.images.map((img, i) => (i === index ? { ...img, ...patch } : img)) }));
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

  function makeMain(index: number) {
    update((d) => ({ images: promoteToMain(d.images, index) }));
    toast.success(`${index}번 에셋을 대표 이미지로 바꿨어요. 저장해야 반영돼요`);
  }

  function remove(index: number) {
    update((d) => ({ images: d.images.filter((_, i) => i !== index) }));
  }

  return (
    <div className="flex flex-col gap-4">
      <Section
        title="캐릭터 에셋"
        description="대화 중 캐릭터의 감정이나 상황에 맞춰 바뀌는 이미지예요."
        action={
          <span className="flex shrink-0 flex-col items-end gap-0.5 text-xs tabular-nums text-muted-foreground">
            <span>
              {draft.images.length} / {CHARACTER_IMAGES_MAX}
            </span>
            {hasMain && (
              <span className="text-[11px]">
                공개 {publicCount} · 비공개 {hiddenCount}
              </span>
            )}
          </span>
        }
      >
        <InfoBox>
          <p>
            AI는 답변할 때마다 아래 <b className="text-foreground">감정·상황 라벨</b> 중 하나를 골라요. 채팅 화면에는 그 라벨과 같은
            이름의 이미지가 표시되고, 맞는 이미지가 없으면 대표 이미지가 보여요. 감정·상황은 프리셋에서 고르거나 직접 입력할 수 있어요.
          </p>
          <p className="mt-1.5">
            <EyeOff className="mr-1 inline size-3.5 align-[-2px]" />
            <b className="text-foreground">비공개 에셋</b>은 프로필에 보이지 않고, 대화 중 처음 등장하면 그 채팅방에서 해금돼요. 깜짝
            장면이나 특별한 순간에 써 보세요.
          </p>
          <p className="mt-1.5">
            <b className="text-foreground">이미지 코드</b>를 정하면 AI가 답변 본문에 <code className="font-mono">img:코드</code>를 써서 그
            자리에 이미지를 넣어요. 공개 에셋의 코드는 AI에게 자동으로 알려 주고, 비공개 에셋은 캐릭터 설정에 &lsquo;고백을 받으면
            img:코드 출력&rsquo;처럼 직접 적어 주세요.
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
          <>
            <div className="flex flex-wrap gap-1.5">
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={remaining <= 0 || progress !== null}
                onClick={() => fileRef.current?.click()}
              >
                {progress ? <Loader2 className="animate-spin" /> : <ImagePlus />}
                {progress ? `업로드 중 ${progress.done}/${progress.total}` : "기기에서 가져오기"}
              </Button>
              <Button type="button" variant="outline" size="sm" disabled={remaining <= 0} onClick={() => setLibraryOpen(true)}>
                <Library /> AI 라이브러리에서 가져오기
              </Button>
              <Button
                type="button"
                variant="secondary"
                size="sm"
                disabled={remaining <= 0}
                onClick={() => setAiOpen(true)}
                className="text-primary"
              >
                <Sparkles /> AI로 만들기
              </Button>
            </div>

            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
              {draft.images.map((image, index) => (
                <div
                  key={image.id}
                  className={cn(
                    "flex min-w-0 flex-col gap-2 rounded-xl border bg-background/40 p-2",
                    image.hidden && index > 0 ? "border-dashed border-primary/40" : "border-border",
                  )}
                >
                  <div className="relative aspect-[3/4] overflow-hidden rounded-lg bg-muted">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={image.url}
                      alt={image.emotion}
                      loading="lazy"
                      className={cn("size-full object-cover", image.hidden && index > 0 && "opacity-70")}
                    />
                    <span className="absolute left-1.5 top-1.5 rounded-md bg-black/65 px-1.5 py-0.5 text-[10px] font-semibold text-white">
                      {index === 0 ? "대표" : index}
                    </span>
                    {index > 0 && (
                      <button
                        type="button"
                        onClick={() => patchImage(index, { hidden: !image.hidden })}
                        className={cn(
                          "absolute right-1.5 top-1.5 flex h-6 items-center gap-1 rounded-md px-1.5 text-[10px] font-semibold text-white",
                          image.hidden ? "bg-primary/90" : "bg-black/65",
                        )}
                        aria-pressed={Boolean(image.hidden)}
                        aria-label={image.hidden ? "공개 에셋으로 바꾸기" : "비공개 에셋으로 바꾸기"}
                      >
                        {image.hidden ? <EyeOff className="size-3" /> : <Eye className="size-3" />}
                        {image.hidden ? "비공개" : "공개"}
                      </button>
                    )}
                  </div>
                  <div className="flex gap-1">
                    <Input
                      value={image.emotion}
                      maxLength={DRAFT_LIMITS.emotion}
                      onChange={(e) => patchImage(index, { emotion: e.target.value })}
                      placeholder="감정·상황"
                      aria-label={`이미지 ${index + 1} 감정·상황 라벨`}
                      aria-invalid={!image.emotion.trim() || undefined}
                      className="h-8 min-w-0"
                    />
                    <Button
                      type="button"
                      variant="outline"
                      size="icon-sm"
                      className="size-8 shrink-0"
                      onClick={() => setDrawerIndex(index)}
                      aria-label="감정·상황 프리셋에서 고르기"
                    >
                      <ListChecks />
                    </Button>
                  </div>
                  <div className="relative">
                    <span className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 font-mono text-[11px] text-muted-foreground">
                      img:
                    </span>
                    <Input
                      value={image.code ?? ""}
                      maxLength={IMAGE_CODE_MAX}
                      onChange={(e) => patchImage(index, { code: e.target.value.replace(/\s+/g, "") })}
                      placeholder="코드 (선택)"
                      aria-label={`이미지 ${index + 1} 이미지 코드`}
                      aria-invalid={badCodes.has(index) || undefined}
                      className="h-8 min-w-0 pl-10 font-mono text-xs"
                    />
                  </div>
                  {index === 0 ? (
                    <p className="px-0.5 text-[11px] leading-snug text-muted-foreground">
                      다른 에셋의 &lsquo;대표로&rsquo;를 누르거나 프로필 탭에서 바꿀 수 있어요.
                    </p>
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
                        size="xs"
                        onClick={() => makeMain(index)}
                        title={`${index}번 에셋을 대표 이미지로 바꾸기`}
                        className="px-1.5 text-muted-foreground"
                      >
                        <Crown /> 대표로
                      </Button>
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
          </>
        )}
        <input
          ref={fileRef}
          type="file"
          accept={IMAGE_ACCEPT}
          multiple
          className="hidden"
          onChange={(e) => void handleFiles(e.target.files)}
        />
        <p className="text-xs text-muted-foreground">파일 이름이 라벨 기본값이 돼요. 예: 웃음.png → 웃음</p>
      </Section>

      <EmotionDrawer
        open={drawerIndex !== null}
        onOpenChange={(open) => !open && setDrawerIndex(null)}
        value={drawerIndex !== null ? (draft.images[drawerIndex]?.emotion ?? "") : ""}
        used={emotions}
        onSelect={(label) => drawerIndex !== null && patchImage(drawerIndex, { emotion: label })}
      />
      {aiOpen && (
        <AiImageDialog
          open
          onOpenChange={setAiOpen}
          mode="asset"
          draft={draft}
          characterId={characterId}
          config={imageConfig}
          remaining={remaining}
          onAdd={addPicks}
        />
      )}
      <AiLibraryDialog
        open={libraryOpen}
        onOpenChange={setLibraryOpen}
        remaining={remaining}
        allowAdult={draft.isAdult}
        existingUrls={draft.images.map((i) => i.url)}
        styles={imageConfig.styles}
        onAdd={addFromLibrary}
      />
    </div>
  );
}
