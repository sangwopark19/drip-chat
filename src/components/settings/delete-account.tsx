"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Loader2, TriangleAlert, UserX } from "lucide-react";
import { toast } from "sonner";
import { authErrorMessage } from "@/components/auth/auth-error";
import { PasswordInput } from "@/components/auth/password-input";
import { PASSWORD_MAX } from "@/components/me/limits";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Textarea } from "@/components/ui/textarea";
import { deleteAccount } from "@/lib/actions/account";
import { authClient } from "@/lib/auth-client";
import { POINT_NAME, REJOIN_BLOCK_DAYS, STAR_NAME, WITHDRAWAL_GRACE_DAYS } from "@/lib/config";
import { WITHDRAWAL_CONFIRM_TEXT, WITHDRAWAL_DETAIL_MAX, WITHDRAWAL_REASONS, type WithdrawalReason } from "./withdrawal-reasons";

const RELOGIN_MESSAGE = authErrorMessage({ code: "SESSION_EXPIRED" });

export function DeleteAccount({
  hasPassword,
  points,
  stars,
  characterCount,
}: {
  hasPassword: boolean;
  points: number;
  stars: number;
  characterCount: number;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState<WithdrawalReason | "">("");
  const [detail, setDetail] = useState("");
  const [agreed, setAgreed] = useState(false);
  const [password, setPassword] = useState("");
  const [confirmText, setConfirmText] = useState("");
  const [needRelogin, setNeedRelogin] = useState(false);
  const [pending, startTransition] = useTransition();

  const ready = Boolean(reason) && agreed && (hasPassword ? password.length > 0 : confirmText.trim() === WITHDRAWAL_CONFIRM_TEXT);

  function submit() {
    if (!ready || !reason) return;
    startTransition(async () => {
      const result = await deleteAccount({
        reason,
        detail,
        ...(hasPassword ? { password } : { confirmText }),
      });
      if (!result.ok) {
        if (result.error === RELOGIN_MESSAGE) setNeedRelogin(true);
        return void toast.error(result.error);
      }
      toast.success(`탈퇴를 신청했어요. ${WITHDRAWAL_GRACE_DAYS}일 안에 다시 로그인하면 철회할 수 있어요.`);
      setOpen(false);
      // 서버가 모든 세션을 지웠다. 브라우저에 남은 세션 쿠키도 지운다.
      await authClient.signOut().catch(() => undefined);
      router.push("/");
      router.refresh();
    });
  }

  async function relogin() {
    await authClient.signOut().catch(() => undefined);
    router.push(`/login?next=${encodeURIComponent("/settings/account")}`);
    router.refresh();
  }

  const losses = [
    `신청하면 바로 모든 기기에서 로그아웃되고, 공개 중인 캐릭터는 비공개로 바뀌며, 자동 충전 카드는 삭제돼요.`,
    `${WITHDRAWAL_GRACE_DAYS}일 뒤 계정이 삭제되면 보유한 ${POINT_NAME} ${points.toLocaleString()}개(유료·보너스 포함)${stars > 0 ? `와 ${STAR_NAME} ${stars.toLocaleString()}개` : ""}가 모두 사라지고 되돌릴 수 없어요. 환불·정산이 필요하면 탈퇴 전에 먼저 신청해 주세요.`,
    `그때 내가 만든 캐릭터${characterCount > 0 ? ` ${characterCount}개` : ""}와 대화 기록, 댓글, 페르소나도 삭제돼요. 다른 이용자의 대화방에는 지난 대화만 남아요.`,
    `${WITHDRAWAL_GRACE_DAYS}일 안에 다시 로그인하면 탈퇴를 철회하거나 캐릭터를 파일로 내려받을 수 있어요.`,
    `계정이 삭제된 뒤 같은 이메일로 ${REJOIN_BLOCK_DAYS}일 동안 다시 가입할 수 없어요.`,
  ];

  return (
    <div className="flex flex-col gap-3">
      <p className="text-sm leading-relaxed text-muted-foreground">
        탈퇴를 신청하면 {WITHDRAWAL_GRACE_DAYS}일 뒤 계정과 활동 기록이 삭제되고 복구할 수 없어요. 그 전에 다시 로그인하면 철회할 수 있어요.
      </p>
      <Dialog
        open={open}
        onOpenChange={(o) => {
          if (pending) return;
          setOpen(o);
          if (!o) setNeedRelogin(false);
        }}
      >
        <DialogTrigger asChild>
          <Button type="button" variant="destructive" size="lg" className="w-fit px-4">
            <UserX /> 회원 탈퇴
          </Button>
        </DialogTrigger>
        <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>정말 탈퇴하시겠어요?</DialogTitle>
            <DialogDescription>탈퇴 전에 아래 내용을 꼭 확인해 주세요.</DialogDescription>
          </DialogHeader>

          <ul className="flex flex-col gap-2 rounded-xl border border-destructive/30 bg-destructive/[0.06] p-3.5">
            {losses.map((text) => (
              <li key={text} className="flex items-start gap-2 text-xs leading-relaxed">
                <TriangleAlert className="mt-px size-3.5 shrink-0 text-destructive" />
                <span>{text}</span>
              </li>
            ))}
          </ul>

          <div className="flex flex-col gap-2">
            <Label>탈퇴하는 이유를 알려 주세요</Label>
            <RadioGroup
              value={reason}
              onValueChange={(v) => setReason(v as WithdrawalReason)}
              className="grid grid-cols-1 gap-1.5 sm:grid-cols-2"
              aria-label="탈퇴 사유"
            >
              {WITHDRAWAL_REASONS.map((r) => (
                <Label
                  key={r.value}
                  htmlFor={`withdraw-${r.value}`}
                  className="flex cursor-pointer items-center gap-2 rounded-lg border bg-muted/30 min-h-11 px-3 text-sub font-normal hover:bg-muted/60"
                >
                  <RadioGroupItem id={`withdraw-${r.value}`} value={r.value} />
                  {r.label}
                </Label>
              ))}
            </RadioGroup>
            <Textarea
              value={detail}
              maxLength={WITHDRAWAL_DETAIL_MAX}
              onChange={(e) => setDetail(e.target.value)}
              placeholder="더 좋은 서비스를 만드는 데 참고할게요. (선택)"
              className="min-h-20 rounded-xl px-3 text-sm"
              aria-label="탈퇴 사유 자세히"
            />
          </div>

          {hasPassword ? (
            <div className="flex flex-col gap-2">
              <Label htmlFor="withdraw-password">비밀번호 확인</Label>
              <PasswordInput
                id="withdraw-password"
                autoComplete="current-password"
                maxLength={PASSWORD_MAX}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
              />
            </div>
          ) : (
            <div className="flex flex-col gap-2">
              <Label htmlFor="withdraw-confirm">확인을 위해 &lsquo;{WITHDRAWAL_CONFIRM_TEXT}&rsquo;를 입력해 주세요</Label>
              <Input
                id="withdraw-confirm"
                value={confirmText}
                onChange={(e) => setConfirmText(e.target.value)}
                placeholder={WITHDRAWAL_CONFIRM_TEXT}
                autoComplete="off"
                className="h-11 rounded-xl px-3"
              />
              <p className="text-xs leading-relaxed text-muted-foreground">
                소셜 로그인 계정은 보안을 위해 로그인한 지 24시간이 지나지 않았을 때만 탈퇴할 수 있어요.
              </p>
            </div>
          )}

          <label htmlFor="withdraw-agree" className="-ml-3.5 flex min-h-11 cursor-pointer items-center gap-2.5 pl-3.5 text-sm">
            <Checkbox id="withdraw-agree" checked={agreed} onCheckedChange={(v) => setAgreed(v === true)} />
            안내 내용을 모두 확인했고, 탈퇴에 동의해요.
          </label>

          {needRelogin && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border bg-muted/30 p-3 text-xs">
              <span className="text-muted-foreground">보안을 위해 다시 로그인한 뒤 탈퇴해 주세요.</span>
              <Button type="button" size="lg" variant="outline" className="px-4" onClick={relogin}>
                다시 로그인
              </Button>
            </div>
          )}

          <DialogFooter>
            <Button type="button" variant="outline" size="lg" onClick={() => setOpen(false)} disabled={pending}>
              취소
            </Button>
            <Button
              type="button"
              size="lg"
              onClick={submit}
              disabled={!ready || pending}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              {pending && <Loader2 className="size-4 animate-spin" />}
              탈퇴 신청
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
