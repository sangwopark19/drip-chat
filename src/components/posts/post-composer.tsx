"use client";

import { useRef, useState, useTransition } from "react";
import Link from "next/link";
import { ImagePlus, Loader2, X } from "lucide-react";
import { toast } from "sonner";
import { IMAGE_ACCEPT, uploadImage } from "@/components/character-editor/upload";
import { ConfirmDialog } from "@/components/character-editor/confirm-dialog";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { createPost, updatePost } from "@/lib/actions/posts";
import { POST_CONTENT_MAX, POST_IMAGES_MAX } from "./limits";

export type PostDraft = { content: string; images: string[]; isAdult: boolean };

const EMPTY: PostDraft = { content: "", images: [], isAdult: false };

/**
 * 게시글 작성·수정. editing이 있으면 수정 모드이며 onDone으로 닫는다.
 * 성인 콘텐츠 표시는 성인 인증을 마친 계정만 켤 수 있다.
 * adultOption이 false(사이트가 성인 콘텐츠를 숨기는 중)면 성인 콘텐츠 표시와 안내를 숨긴다. 이미 성인 게시글이면 수정할 때 켜진 채 잠가 보여 준다
 * (끄면 숨긴 게시글이 전체 공개되고 다시 켤 수 없으므로 서버도 바꾸지 못하게 막는다).
 */
export function PostComposer({
  adultVerified,
  adultOption = true,
  editing,
  onDone,
}: {
  adultVerified: boolean;
  adultOption?: boolean;
  editing?: { id: string; draft: PostDraft };
  onDone?: () => void;
}) {
  const initial = editing?.draft ?? EMPTY;
  const showAdult = adultOption || initial.isAdult;
  const [draft, setDraft] = useState<PostDraft>(initial);
  const [uploading, setUploading] = useState(0);
  const [focused, setFocused] = useState(Boolean(editing));
  const [confirmCancel, setConfirmCancel] = useState(false);
  const [pending, startTransition] = useTransition();
  const fileRef = useRef<HTMLInputElement>(null);

  const dirty = draft.content !== initial.content || draft.images.join() !== initial.images.join() || draft.isAdult !== initial.isAdult;
  const canSubmit = (draft.content.trim().length > 0 || draft.images.length > 0) && !uploading && !pending;

  const reset = () => {
    setDraft(initial);
    setFocused(Boolean(editing));
    onDone?.();
  };

  const addFiles = async (files: FileList | null) => {
    if (!files?.length) return;
    const room = POST_IMAGES_MAX - draft.images.length;
    const list = Array.from(files).slice(0, room);
    if (files.length > room) toast.error(`이미지는 ${POST_IMAGES_MAX}장까지 올릴 수 있어요`);
    setUploading((n) => n + list.length);
    await Promise.all(
      list.map(async (file) => {
        try {
          const url = await uploadImage(file);
          setDraft((d) => (d.images.length >= POST_IMAGES_MAX ? d : { ...d, images: [...d.images, url] }));
        } catch (err) {
          toast.error(err instanceof Error ? err.message : "이미지를 올리지 못했어요");
        } finally {
          setUploading((n) => n - 1);
        }
      }),
    );
    if (fileRef.current) fileRef.current.value = "";
  };

  const submit = () =>
    startTransition(async () => {
      const data = { content: draft.content.trim(), images: draft.images, isAdult: draft.isAdult };
      const res = editing ? await updatePost({ postId: editing.id, data }) : await createPost(data);
      if (!res.ok) return void toast.error(res.error);
      toast.success(editing ? "게시글을 수정했어요" : "게시글을 올렸어요");
      if (!editing) {
        setDraft(EMPTY);
        setFocused(false);
      }
      onDone?.();
    });

  return (
    <div className="flex flex-col gap-3 rounded-card border border-border/70 bg-card p-4">
      <Textarea
        value={draft.content}
        onFocus={() => setFocused(true)}
        onChange={(e) => setDraft((d) => ({ ...d, content: e.target.value.slice(0, POST_CONTENT_MAX) }))}
        placeholder="팔로워에게 소식을 전해 보세요. 새 캐릭터 예고, 작업 후기, 감사 인사 무엇이든 좋아요."
        className={focused ? "min-h-32" : "min-h-16"}
        aria-label="게시글 내용"
      />

      {(draft.images.length > 0 || uploading > 0) && (
        <div className="grid grid-cols-3 gap-2 sm:grid-cols-5">
          {draft.images.map((url, i) => (
            <div key={url} className="relative aspect-square overflow-hidden rounded-lg bg-muted">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={url} alt="" className="size-full object-cover" />
              <button
                type="button"
                onClick={() => setDraft((d) => ({ ...d, images: d.images.filter((_, j) => j !== i) }))}
                className="absolute top-0 right-0 flex size-11 items-start justify-end p-1 text-white"
                aria-label="이미지 빼기"
              >
                <span className="flex size-6 items-center justify-center rounded-full bg-black/70"><X className="size-3.5" /></span>
              </button>
            </div>
          ))}
          {Array.from({ length: uploading }, (_, i) => (
            <div key={`up-${i}`} className="flex aspect-square items-center justify-center rounded-lg bg-muted">
              <Loader2 className="size-5 animate-spin text-muted-foreground" />
            </div>
          ))}
        </div>
      )}

      {focused && (
        <>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <input
                ref={fileRef}
                type="file"
                accept={IMAGE_ACCEPT}
                multiple
                hidden
                onChange={(e) => void addFiles(e.target.files)}
              />
              <Button
                type="button"
                variant="outline"
                size="lg"
                className="px-4"
                disabled={draft.images.length + uploading >= POST_IMAGES_MAX}
                onClick={() => fileRef.current?.click()}
              >
                <ImagePlus /> 이미지 {draft.images.length}/{POST_IMAGES_MAX}
              </Button>
              {showAdult && (
                <Label className="flex min-h-11 items-center gap-2 text-xs font-normal text-muted-foreground">
                  <Switch
                    checked={draft.isAdult}
                    disabled={!adultVerified || !adultOption}
                    onCheckedChange={(v) => setDraft((d) => ({ ...d, isAdult: v }))}
                    aria-label="성인 콘텐츠 포함"
                  />
                  성인 콘텐츠 포함
                </Label>
              )}
            </div>
            <span className="text-xs tabular-nums text-muted-foreground">
              {draft.content.length.toLocaleString()} / {POST_CONTENT_MAX.toLocaleString()}
            </span>
          </div>
          <p className="text-xs leading-relaxed text-muted-foreground">
            {!adultOption
              ? ""
              : adultVerified
                ? "성인 이미지나 표현이 있으면 꼭 '성인 콘텐츠 포함'을 켜 주세요. "
                : "성인 콘텐츠는 성인 인증을 마친 계정만 올릴 수 있어요. "}
            제작자 게시판은 제작자가 직접 운영하는 공간이며, 운영 정책을 어긴 게시글은 표시되지 않을 수 있어요.{" "}
            <Link href="/policy/community" className="underline underline-offset-2">
              커뮤니티 가이드라인
            </Link>
          </p>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="ghost" size="lg" onClick={() => (dirty ? setConfirmCancel(true) : reset())} disabled={pending}>
              취소
            </Button>
            <Button type="button" size="lg" onClick={submit} disabled={!canSubmit}>
              {pending && <Loader2 className="animate-spin" />}
              {editing ? "수정" : "게시"}
            </Button>
          </div>
        </>
      )}

      <ConfirmDialog
        open={confirmCancel}
        onOpenChange={setConfirmCancel}
        title={editing ? "수정을 그만둘까요?" : "작성을 그만둘까요?"}
        description="지금까지 쓴 내용은 저장되지 않아요."
        confirmLabel="그만두기"
        destructive
        onConfirm={() => {
          setConfirmCancel(false);
          reset();
        }}
      />
    </div>
  );
}
