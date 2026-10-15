"use client";

import { useRef, useState } from "react";
import { ImagePlus, Loader2, RefreshCw, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { CHARACTER_DESCRIPTION_MAX, CHARACTER_NAME_MAX } from "@/lib/config";
import { newDraftId } from "@/lib/validation/character";
import { AiGenerateButton } from "./ai-generate-button";
import { Field, Section } from "./field";
import type { TabProps } from "./types";
import { IMAGE_ACCEPT, uploadImage } from "./upload";

export function ProfileTab({ draft, update }: TabProps) {
  const fileRef = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(false);
  const main = draft.images[0];

  async function handleFile(file: File | undefined) {
    if (!file) return;
    setUploading(true);
    try {
      const url = await uploadImage(file);
      update((d) => ({
        images: d.images.length
          ? [{ ...d.images[0], url }, ...d.images.slice(1)]
          : [{ id: newDraftId(), url, emotion: "기본" }],
      }));
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "이미지를 올리지 못했어요");
    } finally {
      setUploading(false);
      if (fileRef.current) fileRef.current.value = "";
    }
  }

  return (
    <div className="flex flex-col gap-4">
      <Section title="기본 정보" description="목록과 프로필에 보이는 캐릭터의 첫인상이에요.">
        <div className="grid gap-5 sm:grid-cols-[180px_minmax(0,1fr)]">
          <div className="flex flex-col gap-2">
            <span className="flex items-center gap-1 text-sm font-medium">
              대표 이미지<span className="text-primary">*</span>
            </span>
            <button
              type="button"
              onClick={() => fileRef.current?.click()}
              disabled={uploading}
              className="group relative flex aspect-[3/4] w-40 items-center justify-center overflow-hidden rounded-xl border border-dashed border-input bg-muted/40 text-muted-foreground transition hover:border-primary/60 hover:text-foreground sm:w-full"
              aria-label={main ? "대표 이미지 변경" : "대표 이미지 올리기"}
            >
              {main ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={main.url} alt="" className="size-full object-cover" />
              ) : (
                <span className="flex flex-col items-center gap-2 text-xs">
                  <ImagePlus className="size-7" />
                  이미지 올리기
                </span>
              )}
              {uploading && (
                <span className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-black/60 text-xs text-white">
                  <Loader2 className="size-6 animate-spin" />
                  업로드 중…
                </span>
              )}
            </button>
            <input
              ref={fileRef}
              type="file"
              accept={IMAGE_ACCEPT}
              className="hidden"
              onChange={(e) => void handleFile(e.target.files?.[0])}
            />
            {main && (
              <div className="flex gap-1.5">
                <Button type="button" variant="outline" size="xs" disabled={uploading} onClick={() => fileRef.current?.click()}>
                  <RefreshCw /> 변경
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="xs"
                  disabled={uploading}
                  onClick={() => update((d) => ({ images: d.images.slice(1) }))}
                  className="text-muted-foreground"
                >
                  <Trash2 /> 삭제
                </Button>
              </div>
            )}
            <p className="text-xs leading-relaxed text-muted-foreground">
              3:4 비율을 권장해요. 5MB 이하 PNG·JPG·WebP·GIF.
            </p>
          </div>

          <div className="flex min-w-0 flex-col gap-5">
            <Field label="이름" htmlFor="character-name" required count={draft.name.length} max={CHARACTER_NAME_MAX}>
              <Input
                id="character-name"
                value={draft.name}
                maxLength={CHARACTER_NAME_MAX}
                onChange={(e) => update({ name: e.target.value })}
                placeholder="캐릭터 이름을 입력하세요"
                className="h-10"
              />
            </Field>
            <Field
              label="캐릭터 소개"
              htmlFor="character-description"
              required
              count={draft.description.length}
              max={CHARACTER_DESCRIPTION_MAX}
              hint="어떤 캐릭터인지, 대화하면 어떤 이야기가 펼쳐지는지 알려 주세요."
              action={
                <AiGenerateButton
                  kind="description"
                  draft={draft}
                  overwrite={Boolean(draft.description.trim())}
                  onResult={({ text }) => {
                    if (text) update({ description: text.slice(0, CHARACTER_DESCRIPTION_MAX) });
                  }}
                >
                  AI 자동 생성
                </AiGenerateButton>
              }
            >
              <Textarea
                id="character-description"
                value={draft.description}
                maxLength={CHARACTER_DESCRIPTION_MAX}
                onChange={(e) => update({ description: e.target.value })}
                placeholder="예: 비 오는 날마다 같은 정류장에서 마주치는 이웃. 오늘은 우산이 하나뿐이다."
                className="min-h-36"
              />
            </Field>
          </div>
        </div>
      </Section>
    </div>
  );
}
