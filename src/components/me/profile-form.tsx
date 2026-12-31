"use client";

import { useRef, useState, useTransition, type ChangeEvent, type FormEvent } from "react";
import { Camera, Loader2, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { updateBasicInfo, updateProfile } from "@/app/(main)/me/actions";
import { IMAGE_ACCEPT, uploadImage } from "@/components/character-editor/upload";
import { PageStyle } from "@/components/layout/page-style";
import { saveSetting, settingSaved } from "@/components/settings/save";
import { SettingsCard } from "@/components/settings/settings-shell";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";
import { GenderPicker } from "./gender-picker";
import { BIO_MAX, fullAge, isValidDate, MIN_SIGNUP_AGE, NICKNAME_MAX, PROFILE_DETAIL_MAX, type GenderValue } from "./limits";

type Profile = { name: string; bio: string };
type BasicInfo = { birthDate: string | null; gender: GenderValue; profileDetail: string };

/**
 * 기본 프로필(/settings/profile). 프로필(닉네임·소개)과 기본 정보(생년월일·성별·상세정보)를 「저장」 하나로 저장한다.
 * 서버 액션은 묶음마다 따로라 바뀐 묶음만 차례로 보내고, 저장된 묶음부터 저장본으로 바꾼다(뒤 묶음이 실패해도 앞 묶음은 다시 보내지 않는다).
 * 사진은 고르는 즉시 저장한다. today는 서버가 넘긴 한국 날짜(YYYY-MM-DD).
 */
export function ProfileForm({ image: initialImage, profile, info, today }: {
  image: string | null;
  profile: Profile;
  info: BasicInfo;
  today: string;
}) {
  const [savedProfile, setSavedProfile] = useState(profile);
  const [savedInfo, setSavedInfo] = useState(info);
  const [name, setName] = useState(profile.name);
  const [bio, setBio] = useState(profile.bio);
  const [birthDate, setBirthDate] = useState(info.birthDate ?? "");
  const [gender, setGender] = useState(info.gender);
  const [detail, setDetail] = useState(info.profileDetail);
  const [saving, startSaving] = useTransition();

  const birthError = !birthDate
    ? null
    : !isValidDate(birthDate) || birthDate > today || birthDate < "1900-01-01"
      ? "생년월일을 올바르게 입력해 주세요."
      : fullAge(birthDate, today) < MIN_SIGNUP_AGE
        ? `만 ${MIN_SIGNUP_AGE}세 이상만 이용할 수 있어요.`
        : null;
  const age = birthDate && !birthError ? fullAge(birthDate, today) : null;

  const nextProfile: Profile = { name: name.trim(), bio: bio.trim() };
  const nextInfo: BasicInfo = { birthDate: birthDate || null, gender, profileDetail: detail.trim() };
  const profileDirty = nextProfile.name !== savedProfile.name || nextProfile.bio !== savedProfile.bio;
  const infoDirty = nextInfo.birthDate !== savedInfo.birthDate || gender !== savedInfo.gender || nextInfo.profileDetail !== savedInfo.profileDetail.trim();
  const dirty = profileDirty || infoDirty;

  function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!dirty || !nextProfile.name || saving) return;
    if (birthError) return void toast.error(birthError);
    startSaving(async () => {
      if (profileDirty) {
        const result = await saveSetting(() => updateProfile(nextProfile));
        if (!result.ok) return void toast.error(result.error);
        setSavedProfile(nextProfile);
      }
      if (infoDirty) {
        const result = await saveSetting(() => updateBasicInfo(nextInfo));
        if (!result.ok) return void toast.error(result.error);
        setSavedInfo(nextInfo);
      }
      settingSaved();
    });
  }

  return (
    <form onSubmit={onSubmit} className="flex flex-col gap-4" noValidate>
      {/* 저장 알림이 바닥에 붙은 저장 줄을 가리지 않게 올린다 (app/layout.tsx의 TOAST_OFFSET) */}
      <PageStyle css=":root { --toast-lift: 4rem; }" />

      <SettingsCard title="프로필" description="다른 이용자에게 보여요.">
        <div className="flex flex-col gap-4">
          <ProfilePhoto initial={initialImage} name={nextProfile.name} />
          <div className="flex flex-col gap-2">
            <FieldHead id="profile-name" label="닉네임" note={`${nextProfile.name.length}/${NICKNAME_MAX}`} />
            <Input
              id="profile-name"
              value={name}
              maxLength={NICKNAME_MAX}
              onChange={(e) => setName(e.target.value)}
              placeholder="닉네임"
              className="h-11 rounded-xl px-3"
            />
          </div>
          <div className="flex flex-col gap-2">
            <FieldHead id="profile-bio" label="소개" note={`${nextProfile.bio.length}/${BIO_MAX}`} />
            <Textarea
              id="profile-bio"
              value={bio}
              maxLength={BIO_MAX}
              onChange={(e) => setBio(e.target.value)}
              placeholder="한 줄 소개를 적어 주세요"
              className="min-h-20 rounded-xl px-3"
            />
          </div>
        </div>
      </SettingsCard>

      <SettingsCard title="기본 정보" description="캐릭터와 대화할 때 나를 어떻게 소개할지 정해요.">
        <div className="flex flex-col gap-4">
          <div className="flex flex-col gap-2">
            <FieldHead id="basic-birth" label="생년월일" note={age !== null && `만 ${age}세`} />
            <Input
              id="basic-birth"
              type="date"
              min="1900-01-01"
              max={today}
              value={birthDate}
              onChange={(e) => setBirthDate(e.target.value)}
              aria-invalid={Boolean(birthError)}
              aria-describedby="basic-birth-note"
              className="h-11 rounded-xl px-3"
            />
            <p id="basic-birth-note" className={cn("text-sub break-keep", birthError ? "text-destructive" : "text-muted-foreground")}>
              {birthError ?? "다른 사람에게 공개되지 않아요. 연령 확인과, 페르소나 없이 대화할 때 캐릭터에게 나이를 알려 주는 데 써요."}
            </p>
          </div>
          <GenderPicker id="basic-gender-label" value={gender} onChange={setGender} />
          <div className="flex flex-col gap-2">
            <FieldHead id="basic-detail" label="상세정보" note={`${nextInfo.profileDetail.length}/${PROFILE_DETAIL_MAX}`} />
            <Textarea
              id="basic-detail"
              value={detail}
              maxLength={PROFILE_DETAIL_MAX}
              onChange={(e) => setDetail(e.target.value)}
              placeholder={
                "캐릭터가 나를 알아볼 수 있게 적어 주세요.\n예: 27살 회사원. 낯을 가리지만 친해지면 장난이 많다. 매운 음식을 좋아한다."
              }
              aria-describedby="basic-detail-note"
              className="min-h-28 rounded-xl px-3"
            />
            <p id="basic-detail-note" className="text-sub break-keep text-muted-foreground">
              페르소나 없이 대화할 때 캐릭터가 참고하는 나의 기본 설명이에요. 성별과 나이도 함께 전달돼요.
            </p>
          </div>
        </div>
      </SettingsCard>

      {/* 세계관 편집(components/worlds/world-editor.tsx)과 같은 저장 줄. 떠 있는 하단 메뉴(--bottom-nav)가 있으면 그 위에 붙는다 */}
      <div className="sticky bottom-[calc(var(--bottom-nav)+0.25rem)] z-20 -mb-15 flex items-center justify-between gap-3 rounded-full border bg-popover p-1.5 pl-5 shadow-[0_10px_30px_rgb(0_0_0/0.18)] lg:bottom-4 lg:-mb-12 dark:shadow-[0_10px_30px_rgb(0_0_0/0.45)]">
        <span role="status" className="min-w-0 text-sub text-muted-foreground">{saving ? "저장 중" : dirty ? "저장 전" : "저장됨"}</span>
        <Button type="submit" size="lg" disabled={!dirty || !nextProfile.name || saving} className="min-w-24">
          {saving && <Loader2 className="animate-spin" />}
          저장
        </Button>
      </div>
    </form>
  );
}

function FieldHead({ id, label, note }: { id: string; label: string; note: string | false }) {
  return (
    <div className="flex items-center justify-between">
      <Label htmlFor={id}>{label}</Label>
      {note && <span className="text-label tabular-nums text-muted-foreground">{note}</span>}
    </div>
  );
}

function ProfilePhoto({ initial, name }: { initial: string | null; name: string }) {
  const fileRef = useRef<HTMLInputElement>(null);
  const [image, setImage] = useState(initial);
  const [uploading, setUploading] = useState(false);
  const [removing, startRemoving] = useTransition();
  const busy = uploading || removing;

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
      settingSaved("프로필 이미지를 바꿨어요");
    } catch {
      toast.error("이미지를 올리지 못했어요");
    } finally {
      setUploading(false);
    }
  }

  function removeImage() {
    startRemoving(async () => {
      const result = await saveSetting(() => updateProfile({ image: null }));
      if (!result.ok) return void toast.error(result.error);
      setImage(null);
      settingSaved("프로필 이미지를 지웠어요");
    });
  }

  return (
    <div className="flex items-center gap-4">
      <button
        type="button"
        onClick={() => fileRef.current?.click()}
        disabled={busy}
        className="group relative shrink-0 rounded-full ring-primary outline-none focus-visible:ring-2"
        aria-label="프로필 이미지 변경"
      >
        <Avatar className="size-20 ring-2 ring-border">
          <AvatarImage src={image ?? undefined} alt="" />
          <AvatarFallback className="bg-muted text-2xl font-bold text-muted-foreground">{(name || "?").slice(0, 1)}</AvatarFallback>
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
        <Button type="button" variant="outline" size="lg" className="px-4" onClick={() => fileRef.current?.click()} disabled={busy}>
          사진 변경
        </Button>
        {image && (
          <Button
            type="button"
            variant="ghost"
            size="icon-lg"
            onClick={removeImage}
            disabled={busy}
            aria-label="프로필 이미지 삭제"
            className="text-muted-foreground"
          >
            <Trash2 />
          </Button>
        )}
      </div>
    </div>
  );
}
