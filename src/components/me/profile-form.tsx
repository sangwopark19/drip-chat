"use client";

import { useRef, useState, useTransition, type ChangeEvent } from "react";
import { Camera, Loader2, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { updateProfile } from "@/app/(main)/me/actions";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { IMAGE_ACCEPT, uploadImage } from "@/components/character-editor/upload";
import { cn } from "@/lib/utils";
import { BIO_MAX, NICKNAME_MAX } from "./limits";

type Profile = { name: string; bio: string; image: string | null };

export function ProfileForm({ profile, creator }: { profile: Profile; creator: boolean }) {
  const fileRef = useRef<HTMLInputElement>(null);
  const [image, setImage] = useState(profile.image);
  const [name, setName] = useState(profile.name);
  const [bio, setBio] = useState(profile.bio);
  const [uploading, setUploading] = useState(false);
  const [saving, startSaving] = useTransition();
  const dirty = name.trim() !== profile.name || bio.trim() !== profile.bio;

  async function onFile(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    setUploading(true);
    try {
      // 공용 업로드 도우미가 형식·용량을 확인하고 큰 사진은 먼저 줄인다.
      let url: string;
      try {
        url = await uploadImage(file);
      } catch (error) {
        toast.error(error instanceof Error ? error.message : "이미지를 올리지 못했어요");
        return;
      }
      const result = await updateProfile({ image: url });
      if (!result.ok) {
        toast.error(result.error);
        return;
      }
      setImage(url);
      toast.success("프로필 이미지를 바꿨어요");
    } catch {
      toast.error("이미지를 올리지 못했어요");
    } finally {
      setUploading(false);
    }
  }

  function removeImage() {
    startSaving(async () => {
      const result = await updateProfile({ image: null });
      if (!result.ok) return void toast.error(result.error);
      setImage(null);
      toast.success("프로필 이미지를 지웠어요");
    });
  }

  function onSave() {
    startSaving(async () => {
      const result = await updateProfile({ name, bio });
      if (!result.ok) return void toast.error(result.error);
      toast.success("프로필을 저장했어요");
    });
  }

  return (
    <div className="flex flex-col gap-6 sm:flex-row sm:items-start">
      <div className="flex flex-col items-center gap-2 sm:w-32">
        <button
          type="button"
          onClick={() => fileRef.current?.click()}
          disabled={uploading}
          className="group relative rounded-full outline-none ring-primary focus-visible:ring-2"
          aria-label="프로필 이미지 변경"
        >
          <Avatar className="size-24 ring-2 ring-border">
            <AvatarImage src={image ?? undefined} alt="" />
            <AvatarFallback className="bg-muted text-3xl font-bold text-muted-foreground">{(name.trim() || "?").slice(0, 1)}</AvatarFallback>
          </Avatar>
          <span
            className={cn(
              "absolute inset-0 flex items-center justify-center rounded-full bg-black/55 transition",
              uploading ? "opacity-100" : "opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100",
            )}
          >
            {uploading ? <Loader2 className="size-6 animate-spin text-white" /> : <Camera className="size-6 text-white" />}
          </span>
        </button>
        <input ref={fileRef} type="file" accept={IMAGE_ACCEPT} className="hidden" onChange={onFile} />
        <div className="flex items-center gap-1">
          <Button type="button" variant="ghost" size="xs" onClick={() => fileRef.current?.click()} disabled={uploading}>
            사진 변경
          </Button>
          {image && (
            <Button
              type="button"
              variant="ghost"
              size="icon-xs"
              onClick={removeImage}
              disabled={uploading || saving}
              aria-label="프로필 이미지 삭제"
              className="text-muted-foreground"
            >
              <Trash2 />
            </Button>
          )}
        </div>
      </div>

      <div className="flex min-w-0 flex-1 flex-col gap-4">
        <div className="flex flex-col gap-2">
          <div className="flex items-center justify-between">
            <Label htmlFor="profile-name">닉네임</Label>
            <span className="text-xs tabular-nums text-muted-foreground">
              {name.trim().length}/{NICKNAME_MAX}
            </span>
          </div>
          <Input
            id="profile-name"
            value={name}
            maxLength={NICKNAME_MAX}
            onChange={(e) => setName(e.target.value)}
            placeholder="닉네임"
            className="h-10 rounded-xl px-3"
          />
        </div>
        <div className="flex flex-col gap-2">
          <div className="flex items-center justify-between">
            <Label htmlFor="profile-bio">소개</Label>
            <span className="text-xs tabular-nums text-muted-foreground">
              {bio.trim().length}/{BIO_MAX}
            </span>
          </div>
          <Textarea
            id="profile-bio"
            value={bio}
            maxLength={BIO_MAX}
            onChange={(e) => setBio(e.target.value)}
            placeholder={creator ? "제작자 페이지에 보일 한 줄 소개를 적어 주세요" : "한 줄 소개를 적어 주세요"}
            className="min-h-20 rounded-xl px-3"
          />
        </div>
        <div className="flex justify-end">
          <Button type="button" onClick={onSave} disabled={!dirty || !name.trim() || saving} className="h-9 px-4">
            {saving && <Loader2 className="size-4 animate-spin" />}
            저장
          </Button>
        </div>
      </div>
    </div>
  );
}
