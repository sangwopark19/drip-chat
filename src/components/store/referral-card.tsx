"use client";

import { useState, useTransition } from "react";
import { Check, Copy, Link2, Loader2, Users } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { submitReferralCode } from "@/lib/actions/rewards";
import { POINT_NAME } from "@/lib/config";
import { formatDateTime } from "./format";
import { REFERRAL_ENTRY_DAYS } from "./referral-cookie";

async function copy(text: string, done: string) {
  try {
    await navigator.clipboard.writeText(text);
    toast.success(done);
  } catch {
    toast.error("복사하지 못했어요. 직접 선택해 복사해 주세요");
  }
}

export function ReferralCard({
  code,
  invited,
  waiting,
  earned,
  referredBy,
  referredRewarded,
  canEnter,
  deadline,
  pendingCode,
}: {
  code: string;
  invited: number;
  waiting: number;
  earned: number;
  referredBy: string | null;
  /** 친구에게 받은 코드로 첫 결제 보상을 이미 받았는지 */
  referredRewarded: boolean;
  canEnter: boolean;
  deadline: Date;
  pendingCode: string;
}) {
  const [friendCode, setFriendCode] = useState(pendingCode);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const invitePath = `/invite/${code}`;

  function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!friendCode.trim()) return;
    startTransition(async () => {
      const result = await submitReferralCode(friendCode);
      if (!result.ok) return void setError(result.error);
      setError(null);
      toast.success(`${result.data.referrerName}님의 초대 코드를 등록했어요`, {
        description: `첫 결제를 하면 나와 친구 모두 ${result.data.reward.toLocaleString()}${POINT_NAME}을 받아요.`,
      });
    });
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-3 rounded-2xl border border-border/70 bg-background/40 p-4">
        <div className="flex items-center justify-between gap-3">
          <div className="flex min-w-0 flex-col gap-0.5">
            <span className="text-xs text-muted-foreground">내 초대 코드</span>
            <span className="font-mono text-xl font-bold tracking-[0.2em]">{code}</span>
          </div>
          <div className="flex shrink-0 gap-1.5">
            <Button type="button" variant="outline" size="sm" onClick={() => copy(code, "초대 코드를 복사했어요")}>
              <Copy /> 코드
            </Button>
            <Button
              type="button"
              size="sm"
              className="bg-brand text-white"
              onClick={() => copy(`${window.location.origin}${invitePath}`, "초대 링크를 복사했어요")}
            >
              <Link2 /> 링크
            </Button>
          </div>
        </div>
        <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
          <Users className="size-3.5" />
          지금까지 친구 <b className="font-semibold text-foreground tabular-nums">{invited.toLocaleString()}</b>명을 초대해{" "}
          <b className="font-semibold text-foreground tabular-nums">{earned.toLocaleString()}</b>
          {POINT_NAME}을 받았어요.
          {waiting > 0 && ` (첫 결제 기다리는 친구 ${waiting.toLocaleString()}명)`}
        </p>
      </div>

      <div className="flex flex-col gap-2">
        <span className="text-sm font-medium">친구에게 받은 코드</span>
        {referredBy ? (
          <p className="flex items-center gap-1.5 rounded-xl border border-primary/25 bg-primary/5 px-3.5 py-2.5 text-sm">
            <Check className="size-4 text-primary" />
            {referredBy}님의 초대 코드를 등록했어요.{!referredRewarded && " 첫 결제를 하면 둘 다 보상을 받아요."}
          </p>
        ) : canEnter ? (
          <form onSubmit={onSubmit} className="flex flex-col gap-2">
            <div className="flex gap-2">
              <Input
                value={friendCode}
                onChange={(e) => {
                  setFriendCode(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ""));
                  setError(null);
                }}
                placeholder="친구의 초대 코드"
                maxLength={16}
                autoComplete="off"
                autoCapitalize="characters"
                spellCheck={false}
                aria-label="친구의 초대 코드"
                aria-invalid={error ? true : undefined}
                className="h-10 flex-1 font-mono tracking-wider uppercase"
              />
              <Button type="submit" disabled={pending || !friendCode.trim()} className="h-10 rounded-xl px-4 font-semibold">
                {pending && <Loader2 className="animate-spin" />}
                등록
              </Button>
            </div>
            {error && <p className="text-xs text-rose-400">{error}</p>}
            <p className="text-xs text-muted-foreground">
              {formatDateTime(deadline)}까지 한 번만 등록할 수 있어요.
              {pendingCode && " 초대 링크로 들어온 코드를 미리 채워 뒀어요."}
            </p>
          </form>
        ) : (
          <p className="rounded-xl border border-dashed px-3.5 py-2.5 text-xs text-muted-foreground">
            초대 코드는 가입 후 {REFERRAL_ENTRY_DAYS}일 안에만 등록할 수 있어요.
          </p>
        )}
      </div>
    </div>
  );
}
