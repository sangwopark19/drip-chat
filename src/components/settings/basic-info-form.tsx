"use client";

import { useState, useTransition } from "react";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";
import { updateBasicInfo } from "@/app/(main)/me/actions";
import {
  fullAge,
  GENDER_OPTIONS,
  isValidDate,
  MIN_SIGNUP_AGE,
  PROFILE_DETAIL_MAX,
  type GenderValue,
} from "@/components/me/limits";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";

type Info = { birthDate: string | null; gender: GenderValue; profileDetail: string };

/** 생년월일·성별·상세정보. today는 서버가 넘긴 한국 날짜(YYYY-MM-DD) */
export function BasicInfoForm({ initial, today }: { initial: Info; today: string }) {
  const [birthDate, setBirthDate] = useState(initial.birthDate ?? "");
  const [gender, setGender] = useState<GenderValue>(initial.gender);
  const [detail, setDetail] = useState(initial.profileDetail);
  const [saved, setSaved] = useState(initial);
  const [pending, startTransition] = useTransition();

  const birthError = !birthDate
    ? null
    : !isValidDate(birthDate) || birthDate > today || birthDate < "1900-01-01"
      ? "생년월일을 올바르게 입력해 주세요."
      : fullAge(birthDate, today) < MIN_SIGNUP_AGE
        ? `만 ${MIN_SIGNUP_AGE}세 이상만 이용할 수 있어요.`
        : null;
  const age = birthDate && !birthError ? fullAge(birthDate, today) : null;
  const dirty =
    (birthDate || null) !== saved.birthDate || gender !== saved.gender || detail.trim() !== saved.profileDetail.trim();

  function onSave() {
    if (birthError) return void toast.error(birthError);
    const next: Info = { birthDate: birthDate || null, gender, profileDetail: detail.trim() };
    startTransition(async () => {
      const result = await updateBasicInfo(next);
      if (!result.ok) return void toast.error(result.error);
      setSaved(next);
      toast.success("기본 정보를 저장했어요");
    });
  }

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-col gap-2">
        <div className="flex items-center justify-between">
          <Label htmlFor="basic-birth">생년월일</Label>
          {age !== null && <span className="text-xs text-muted-foreground">만 {age}세</span>}
        </div>
        <Input
          id="basic-birth"
          type="date"
          min="1900-01-01"
          max={today}
          value={birthDate}
          onChange={(e) => setBirthDate(e.target.value)}
          aria-invalid={Boolean(birthError)}
          className="h-10 rounded-xl px-3 [color-scheme:dark]"
        />
        {birthError ? (
          <p className="text-xs text-destructive">{birthError}</p>
        ) : (
          <p className="text-xs text-muted-foreground">
            다른 사람에게 공개되지 않아요. 연령 확인과, 페르소나 없이 대화할 때 캐릭터에게 나이를 알려 주는 데 써요.
          </p>
        )}
      </div>

      <div className="flex flex-col gap-2">
        <Label id="basic-gender-label">성별</Label>
        <div role="radiogroup" aria-labelledby="basic-gender-label" className="grid grid-cols-3 gap-2">
          {GENDER_OPTIONS.map((g) => (
            <button
              key={g.value || "none"}
              type="button"
              role="radio"
              aria-checked={gender === g.value}
              onClick={() => setGender(g.value)}
              className={cn(
                "h-10 rounded-xl border bg-muted/30 text-sm font-medium transition-colors hover:bg-muted/60",
                gender === g.value && "border-primary/60 bg-primary/10 text-primary hover:bg-primary/10",
              )}
            >
              {g.label}
            </button>
          ))}
        </div>
      </div>

      <div className="flex flex-col gap-2">
        <div className="flex items-center justify-between">
          <Label htmlFor="basic-detail">상세정보</Label>
          <span className="text-xs tabular-nums text-muted-foreground">
            {detail.trim().length}/{PROFILE_DETAIL_MAX}
          </span>
        </div>
        <Textarea
          id="basic-detail"
          value={detail}
          maxLength={PROFILE_DETAIL_MAX}
          onChange={(e) => setDetail(e.target.value)}
          placeholder={
            "캐릭터가 나를 알아볼 수 있게 적어 주세요.\n예: 27살 회사원. 낯을 가리지만 친해지면 장난이 많다. 매운 음식을 좋아한다."
          }
          className="min-h-28 rounded-xl px-3"
        />
        <p className="text-xs leading-relaxed text-muted-foreground">
          페르소나 없이 대화할 때 캐릭터가 참고하는 나의 기본 설명이에요. 성별과 나이도 함께 전달돼요.
        </p>
      </div>

      <div className="flex justify-end">
        <Button type="button" onClick={onSave} disabled={!dirty || pending} className="h-9 rounded-xl px-4">
          {pending && <Loader2 className="size-4 animate-spin" />}
          저장
        </Button>
      </div>
    </div>
  );
}
