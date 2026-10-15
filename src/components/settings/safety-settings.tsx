"use client";

import { useState, useTransition, type ReactNode } from "react";
import { BadgeCheck, Clock, Loader2, ShieldAlert, XCircle } from "lucide-react";
import { toast } from "sonner";
import { updateShowAdult } from "@/app/(main)/me/actions";
import { ADULT_AGE } from "@/components/me/limits";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { requestAdultVerification } from "@/lib/actions/account";
import { formatDate } from "@/lib/format";

/** 성인작 보기 토글. 성인 인증 전에는 켤 수 없다. */
export function AdultToggle({ initial, adultVerified }: { initial: boolean; adultVerified: boolean }) {
  const [on, setOn] = useState(initial && adultVerified);
  const [pending, startTransition] = useTransition();

  function change(next: boolean) {
    const previous = on;
    setOn(next);
    startTransition(async () => {
      const result = await updateShowAdult(next);
      if (!result.ok) {
        setOn(previous);
        return void toast.error(result.error);
      }
      toast.success(next ? "성인작 보기를 켰어요" : "세이프티 필터를 다시 켰어요");
    });
  }

  return (
    <div className="flex items-start justify-between gap-4 rounded-xl border bg-muted/30 p-4">
      <div className="flex min-w-0 flex-col gap-1">
        <Label htmlFor="safety-adult" className="font-semibold">
          성인작 보기
          <span className="rounded bg-red-600 px-1 py-px text-[10px] font-bold text-white">19</span>
          {pending && <Loader2 className="size-3.5 animate-spin text-muted-foreground" />}
        </Label>
        <p className="text-xs leading-relaxed text-muted-foreground">
          {adultVerified
            ? "켜면 성인 캐릭터도 홈·랭킹·검색에 함께 보여요. 끄면 다시 세이프티 필터가 적용돼요."
            : "성인 인증을 마친 계정만 켤 수 있어요. 지금은 세이프티 필터가 적용되고 있어요."}
        </p>
      </div>
      <Switch id="safety-adult" checked={on} disabled={!adultVerified || pending} onCheckedChange={change} />
    </div>
  );
}

export type AdultRequest = {
  status: string;
  birthYear: number;
  note: string;
  createdAt: string;
  reviewedAt: string | null;
} | null;

/** 성인 인증 상태와 신청 폼 */
export function AdultVerification({
  adultVerified,
  latest,
  thisYear,
}: {
  adultVerified: boolean;
  latest: AdultRequest;
  thisYear: number;
}) {
  const [birthYear, setBirthYear] = useState("");
  const [confirmed, setConfirmed] = useState(false);
  const [pending, startTransition] = useTransition();

  if (adultVerified) {
    return (
      <StatusBox
        icon={<BadgeCheck className="size-5" />}
        tone="text-emerald-400 bg-emerald-500/12"
        title="성인 인증이 완료된 계정이에요"
        body="세이프티 필터를 끄고 성인작을 볼 수 있어요."
      />
    );
  }

  if (latest?.status === "pending") {
    return (
      <StatusBox
        icon={<Clock className="size-5" />}
        tone="text-amber-300 bg-amber-500/12"
        title="성인 인증을 확인하고 있어요"
        body={`${formatDate(latest.createdAt)}에 신청했어요. 운영자가 확인한 뒤 승인되면 알림으로 알려 드릴게요.`}
      />
    );
  }

  const year = Number(birthYear);
  const yearOk = /^\d{4}$/.test(birthYear) && year >= 1900 && year <= thisYear;
  const ageOk = yearOk && thisYear - year >= ADULT_AGE;

  function submit() {
    if (!yearOk) return void toast.error("출생연도를 숫자 4자리로 입력해 주세요");
    if (!ageOk) return void toast.error(`만 ${ADULT_AGE}세 이상만 신청할 수 있어요`);
    startTransition(async () => {
      const result = await requestAdultVerification({ birthYear: year });
      if (!result.ok) return void toast.error(result.error);
      toast.success("성인 인증을 신청했어요. 확인이 끝나면 알려 드릴게요");
    });
  }

  return (
    <div className="flex flex-col gap-4">
      {latest?.status === "rejected" && (
        <StatusBox
          icon={<XCircle className="size-5" />}
          tone="text-destructive bg-destructive/12"
          title="지난 신청이 반려됐어요"
          body={latest.note ? `사유: ${latest.note}` : "입력한 정보를 확인할 수 없었어요. 정보를 확인한 뒤 다시 신청해 주세요."}
        />
      )}
      <div className="flex flex-col gap-2">
        <Label htmlFor="adult-year">출생연도</Label>
        <Input
          id="adult-year"
          inputMode="numeric"
          maxLength={4}
          placeholder={`예: ${thisYear - 25}`}
          value={birthYear}
          onChange={(e) => setBirthYear(e.target.value.replace(/\D/g, "").slice(0, 4))}
          aria-invalid={birthYear.length === 4 && !ageOk}
          className="h-10 rounded-xl px-3"
        />
        {birthYear.length === 4 && yearOk && !ageOk ? (
          <p className="text-xs text-destructive">만 {ADULT_AGE}세 이상만 신청할 수 있어요.</p>
        ) : (
          <p className="text-xs text-muted-foreground">
            청소년 보호법에 따라 만 {ADULT_AGE}세가 되는 해({thisYear - ADULT_AGE}년생)부터 신청할 수 있어요.
          </p>
        )}
      </div>
      <label
        htmlFor="adult-confirm"
        className="flex cursor-pointer items-start gap-2.5 text-xs leading-relaxed text-muted-foreground"
      >
        <Checkbox id="adult-confirm" checked={confirmed} onCheckedChange={(v) => setConfirmed(v === true)} className="mt-px" />
        본인의 정보로 신청하며, 허위로 신청하면 이용이 제한될 수 있다는 점을 확인했어요.
      </label>
      <Button
        type="button"
        onClick={submit}
        disabled={pending || !confirmed || !birthYear}
        className="bg-brand h-10 rounded-xl font-semibold text-white"
      >
        {pending && <Loader2 className="size-4 animate-spin" />}
        성인 인증 신청
      </Button>
      <p className="flex items-start gap-1.5 text-[11px] leading-relaxed text-muted-foreground">
        <ShieldAlert className="mt-px size-3.5 shrink-0 text-amber-400" />
        휴대폰 본인인증 연동 전까지는 운영자가 신청 내용을 확인한 뒤 승인해요. 확인을 위해 추가 자료를 요청드릴 수 있어요.
      </p>
    </div>
  );
}

function StatusBox({ icon, tone, title, body }: { icon: ReactNode; tone: string; title: string; body: string }) {
  return (
    <div className="flex items-start gap-3 rounded-xl border bg-muted/30 p-4">
      <span className={`flex size-9 shrink-0 items-center justify-center rounded-full ${tone}`}>{icon}</span>
      <div className="flex min-w-0 flex-col gap-0.5">
        <p className="text-sm font-semibold">{title}</p>
        <p className="text-xs leading-relaxed text-muted-foreground">{body}</p>
      </div>
    </div>
  );
}
