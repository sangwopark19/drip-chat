"use client";

import { useState, useTransition, type ReactNode } from "react";
import Link from "next/link";
import { BadgeCheck, Clock, Loader2, ShieldAlert, Smartphone } from "lucide-react";
import { toast } from "sonner";
import { updateShowAdult } from "@/app/(main)/me/actions";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { startAdultVerification } from "@/lib/actions/identity";
import { formatDate } from "@/lib/format";
import { VERIFY_RESULT_MESSAGES, type VerifyResult } from "@/lib/identity/policy";
import type { ProviderForm } from "@/lib/identity/types";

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

/** 업체 본인확인 창으로 간다(같은 창에서 이동). GET은 주소로 이동하고 POST는 폼을 보낸다 */
function submitProviderForm(form: ProviderForm) {
  if (form.method === "GET") {
    // GET 폼은 action의 기존 쿼리를 지우므로 주소에 직접 붙여 이동한다.
    const url = new URL(form.action, window.location.href);
    for (const [name, value] of Object.entries(form.fields)) url.searchParams.set(name, value);
    window.location.assign(url.toString());
    return;
  }
  const el = document.createElement("form");
  el.method = form.method.toLowerCase();
  el.action = form.action;
  for (const [name, value] of Object.entries(form.fields)) {
    const input = document.createElement("input");
    input.type = "hidden";
    input.name = name;
    input.value = value;
    el.appendChild(input);
  }
  document.body.appendChild(el);
  el.submit();
}

/** 성인 인증 상태와 휴대폰 본인확인 시작 버튼 */
export function AdultVerification({
  verified,
  verifiedAt,
  until,
  canStart,
  available,
  providerLabel,
  result,
  backTo,
  returnTo,
}: {
  verified: boolean;
  verifiedAt: string | null;
  until: string | null;
  /** 지금 본인확인을 시작할 수 있는지(인증 전·만료 뒤·만료 30일 전부터) */
  canStart: boolean;
  /** 본인확인 업체 설정이 되어 있는지 */
  available: boolean;
  providerLabel: string | null;
  /** 업체에서 돌아온 결과(?verify=) */
  result: VerifyResult | null;
  /** 성인 인증 뒤 돌아갈 화면 */
  backTo: string | null;
  returnTo: string;
}) {
  const [pending, startTransition] = useTransition();
  const [leaving, setLeaving] = useState(false);
  const expired = !verified && Boolean(verifiedAt);
  const message = result ? VERIFY_RESULT_MESSAGES[result] : null;

  function start() {
    startTransition(async () => {
      const res = await startAdultVerification({ returnTo });
      if (!res.ok) return void toast.error(res.error);
      setLeaving(true);
      submitProviderForm(res.data);
    });
  }

  return (
    <div className="flex flex-col gap-4">
      {message && (
        <div
          role="status"
          className={`flex flex-col gap-1 rounded-xl border p-3.5 ${
            message.tone === "success" ? "border-emerald-500/30 bg-emerald-500/10" : "border-destructive/30 bg-destructive/10"
          }`}
        >
          <p className="text-sm font-semibold">{message.title}</p>
          <p className="text-xs leading-relaxed text-muted-foreground">{message.body}</p>
          {message.tone === "success" && backTo && (
            <Link href={backTo} className="mt-1 text-xs font-semibold text-primary underline-offset-2 hover:underline">
              보던 화면으로 돌아가기
            </Link>
          )}
        </div>
      )}
      {verified ? (
        <StatusBox
          icon={<BadgeCheck className="size-5" />}
          tone="text-emerald-400 bg-emerald-500/12"
          title={canStart ? "성인 인증이 곧 끝나요" : "성인 인증이 완료된 계정이에요"}
          body={`${formatDate(until)}까지 유효해요. 휴대폰 본인확인은 1년마다 다시 해요.`}
        />
      ) : expired ? (
        <StatusBox
          icon={<Clock className="size-5" />}
          tone="text-amber-300 bg-amber-500/12"
          title="성인 인증 기간이 끝났어요"
          body={`${formatDate(until)}에 끝났어요. 휴대폰 본인확인을 다시 하면 성인 콘텐츠를 볼 수 있어요.`}
        />
      ) : null}
      {canStart && (
        <>
          <div className="flex items-start gap-3 rounded-xl border border-red-500/30 bg-red-500/5 p-3.5">
            <span className="flex size-9 shrink-0 items-center justify-center rounded-full border-2 border-red-600 text-sm font-black text-red-500">
              19
            </span>
            <p className="text-[11px] leading-relaxed text-muted-foreground">
              이 정보내용은 청소년유해매체물로서 「정보통신망 이용촉진 및 정보보호 등에 관한 법률」 및 「청소년 보호법」에 따라 19세
              미만의 청소년이 이용할 수 없습니다.
            </p>
          </div>
          <Button
            type="button"
            onClick={start}
            disabled={!available || pending || leaving}
            className="bg-brand h-10 rounded-xl font-semibold text-white"
          >
            {pending || leaving ? <Loader2 className="size-4 animate-spin" /> : <Smartphone className="size-4" />}
            {verified || expired ? "휴대폰 본인확인 다시 하기" : "휴대폰 본인확인"}
          </Button>
          <p className="flex items-start gap-1.5 text-[11px] leading-relaxed text-muted-foreground">
            <ShieldAlert className="mt-px size-3.5 shrink-0 text-amber-400" />
            {available
              ? `${providerLabel ?? "본인확인"} 창에서 본인 명의 휴대폰(PASS 앱 또는 문자)으로 인증해요. 한 사람은 한 계정만 성인 인증할 수 있어요.`
              : "휴대폰 본인확인을 준비하고 있어요. 준비가 끝나면 공지로 알려 드릴게요."}
          </p>
        </>
      )}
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
