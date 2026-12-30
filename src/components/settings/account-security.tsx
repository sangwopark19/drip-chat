"use client";

import { useEffect, useLayoutEffect, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { Loader2, LogOut, MailCheck, MailWarning, Terminal } from "lucide-react";
import { toast } from "sonner";
import { authErrorMessage } from "@/components/auth/auth-error";
import { PasswordInput } from "@/components/auth/password-input";
import { PASSWORD_MAX, PASSWORD_MIN } from "@/components/me/limits";
import { SettingsCard } from "@/components/settings/settings-shell";
import { couponCode, couponHref } from "@/components/store/coupon-link";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import { authClient } from "@/lib/auth-client";

const RESEND_SECONDS = 60;

function useCooldown() {
  const [left, setLeft] = useState(0);
  useEffect(() => {
    if (left <= 0) return;
    const timer = setTimeout(() => setLeft((s) => s - 1), 1000);
    return () => clearTimeout(timer);
  }, [left]);
  return [left, () => setLeft(RESEND_SECONDS)] as const;
}

function DevMailNotice() {
  return (
    <p className="flex items-start gap-2 rounded-card border border-border/60 bg-muted/40 p-3 text-label leading-relaxed text-muted-foreground">
      <Terminal className="mt-px size-3.5 shrink-0" />
      <span>개발 모드: 메일 발송(RESEND_API_KEY)이 꺼져 있어 링크는 개발 서버 로그에 [mail]로 찍혀요.</span>
    </p>
  );
}

/** 이메일 인증 상태와 인증 메일 보내기. 링크를 누르면 이 화면(?verify=done)으로 돌아온다. */
export function EmailVerification({
  email,
  verified,
  devMailNotice,
}: {
  email: string;
  verified: boolean;
  devMailNotice: boolean;
}) {
  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex min-w-0 flex-col gap-0.5">
          <span className="text-sub text-muted-foreground">로그인 이메일</span>
          <span className="truncate text-body font-medium">{email}</span>
        </div>
        {verified ? (
          <span className="flex items-center gap-1 rounded-full bg-muted px-2.5 py-1 text-label font-semibold">
            <MailCheck className="size-3.5" /> 인증 완료
          </span>
        ) : (
          <span className="flex items-center gap-1 rounded-full bg-amber-500/12 px-2.5 py-1 text-label font-semibold text-amber-300">
            <MailWarning className="size-3.5" /> 인증 전
          </span>
        )}
      </div>
      {!verified && (
        <div className="flex flex-col gap-2.5 border-t border-border/60 pt-3">
          <VerificationRequest email={email} />
          {devMailNotice && <DevMailNotice />}
        </div>
      )}
    </div>
  );
}

/**
 * 계정 설정은 기존 화면, 쿠폰에서 요청한 메일은 코드가 채워진 상점으로 돌아간다.
 * gift는 인증하면 바로 받는 크리스마스 쿠폰 화면으로 돌아갈 고정 경로다.
 */
export function VerificationRequest({ email, coupon, gift }: { email: string; coupon?: string; gift?: string }) {
  const router = useRouter();
  const [pending, setPending] = useState(false);
  const [sent, setSent] = useState(false);
  const [error, setError] = useState("");
  const [cooldown, startCooldown] = useCooldown();
  const forCoupon = coupon !== undefined || !!gift;
  const disabled = pending || cooldown > 0 || (coupon !== undefined && !couponCode(coupon));

  async function send() {
    if (disabled) return;
    setPending(true);
    setError("");
    try {
      const callbackURL = gift ?? (coupon !== undefined ? couponHref(coupon, "done") : "/settings/account?verify=done");
      const result = await authClient.sendVerificationEmail({ email, callbackURL });
      if (result.error) {
        if (result.error.code === "EMAIL_ALREADY_VERIFIED") router.refresh();
        setError(authErrorMessage(result.error));
        return;
      }
      setSent(true);
      startCooldown();
      toast.success("인증 메일을 보냈어요. 메일함을 확인해 주세요");
    } catch {
      setError("메일 발송을 확인하지 못했어요. 잠시 후 다시 시도해 주세요.");
    } finally {
      setPending(false);
    }
  }

  return (
    <>
      <p className="break-keep text-sub text-muted-foreground">
        {forCoupon ? (
          <>
            <span data-track-mask className="break-all font-medium text-foreground">{email}</span> 주소로 받은 메일에서 인증하면 {gift ? "쿠폰이 바로 들어와요." : "쿠폰 등록 화면으로 돌아와요."}
          </>
        ) : "이메일을 인증하면 비밀번호를 잊었을 때 계정을 되찾고, 결제·정책 안내를 정확히 받을 수 있어요."}
        {sent && " 메일의 링크는 1시간 동안 유효해요. 메일이 없으면 스팸함도 확인해 주세요."}
      </p>
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      <Button
        type="button"
        variant={forCoupon ? "default" : "outline"}
        size="lg"
        className={forCoupon ? undefined : "w-fit px-4"}
        onClick={send}
        data-track={forCoupon ? "coupon_verify" : undefined}
        disabled={disabled}
      >
        {pending && <Loader2 className="size-4 animate-spin" />}
        {cooldown > 0 ? `${cooldown}초 후 다시 보낼 수 있어요` : sent ? "인증 메일 다시 보내기" : "인증 메일 보내기"}
      </Button>
      {sent && forCoupon && (
        <Button type="button" variant="outline" size="lg" onClick={() => router.refresh()}>
          다른 창에서 인증했다면 다시 확인
        </Button>
      )}
    </>
  );
}

/** 비밀번호 카드. 입력칸은 「비밀번호 변경」을 눌러야 펼친다 */
export function ChangePassword() {
  const [open, setOpen] = useState(false);
  // 다른 화면으로 가면 접는다. 떠난 화면도 남아 있어서(Activity) 그대로 두면 쓰던 비밀번호가 입력칸에 남는다.
  useLayoutEffect(() => () => setOpen(false), []);

  return (
    <SettingsCard
      title="비밀번호"
      action={
        !open && (
          <Button type="button" variant="outline" size="lg" className="-my-1.5 shrink-0 px-4" onClick={() => setOpen(true)}>
            비밀번호 변경
          </Button>
        )
      }
    >
      {open ? <ChangePasswordForm onClose={() => setOpen(false)} /> : undefined}
    </SettingsCard>
  );
}

/** 현재 비밀번호를 확인하고 바꾼다. 다른 기기 로그아웃을 고를 수 있다 */
function ChangePasswordForm({ onClose }: { onClose: () => void }) {
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [confirm, setConfirm] = useState("");
  const [revokeOthers, setRevokeOthers] = useState(true);
  const [submitted, setSubmitted] = useState(false);
  const [pending, setPending] = useState(false);

  const nextError =
    next.length < PASSWORD_MIN
      ? `새 비밀번호는 ${PASSWORD_MIN}자 이상이어야 해요.`
      : next.length > PASSWORD_MAX
        ? "비밀번호가 너무 길어요."
        : next === current
          ? "지금 쓰는 비밀번호와 다르게 정해 주세요."
          : null;
  const confirmError = confirm !== next ? "새 비밀번호가 서로 달라요." : null;

  async function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setSubmitted(true);
    if (pending || !current || nextError || confirmError) return;
    setPending(true);
    const { error } = await authClient.changePassword({
      currentPassword: current,
      newPassword: next,
      revokeOtherSessions: revokeOthers,
    });
    setPending(false);
    if (error) return void toast.error(authErrorMessage(error));
    onClose();
    toast.success(revokeOthers ? "비밀번호를 바꾸고 다른 기기에서 로그아웃했어요" : "비밀번호를 바꿨어요");
  }

  return (
    <form onSubmit={onSubmit} className="flex flex-col gap-4" noValidate>
      <div className="flex flex-col gap-2">
        <Label htmlFor="pw-current">현재 비밀번호</Label>
        <PasswordInput
          id="pw-current"
          autoComplete="current-password"
          value={current}
          maxLength={PASSWORD_MAX}
          onChange={(e) => setCurrent(e.target.value)}
          aria-invalid={submitted && !current}
          autoFocus
        />
        {submitted && !current && <p className="text-xs text-destructive">현재 비밀번호를 입력해 주세요.</p>}
      </div>
      <div className="flex flex-col gap-2">
        <Label htmlFor="pw-next">새 비밀번호</Label>
        <PasswordInput
          id="pw-next"
          autoComplete="new-password"
          placeholder={`${PASSWORD_MIN}자 이상`}
          value={next}
          maxLength={PASSWORD_MAX}
          onChange={(e) => setNext(e.target.value)}
          aria-invalid={submitted && Boolean(nextError)}
        />
        {submitted && nextError && <p className="text-xs text-destructive">{nextError}</p>}
      </div>
      <div className="flex flex-col gap-2">
        <Label htmlFor="pw-confirm">새 비밀번호 확인</Label>
        <PasswordInput
          id="pw-confirm"
          autoComplete="new-password"
          value={confirm}
          maxLength={PASSWORD_MAX}
          onChange={(e) => setConfirm(e.target.value)}
          aria-invalid={submitted && Boolean(confirmError)}
        />
        {submitted && confirmError && <p className="text-xs text-destructive">{confirmError}</p>}
      </div>
      <label htmlFor="pw-revoke" className="-ml-3.5 flex min-h-11 cursor-pointer items-center gap-2.5 pl-3.5 text-body">
        <Checkbox id="pw-revoke" checked={revokeOthers} onCheckedChange={(v) => setRevokeOthers(v === true)} />
        다른 기기에서 모두 로그아웃
      </label>
      <div className="flex justify-end gap-2">
        <Button type="button" variant="outline" size="lg" onClick={onClose} disabled={pending}>
          취소
        </Button>
        <Button type="submit" size="lg" disabled={pending}>
          {pending && <Loader2 className="size-4 animate-spin" />}
          비밀번호 변경
        </Button>
      </div>
    </form>
  );
}

/** 소셜 가입 계정: 재설정 메일로 이메일 로그인용 비밀번호를 만든다. */
export function SetPasswordByEmail({ email, devMailNotice }: { email: string; devMailNotice: boolean }) {
  const [pending, setPending] = useState(false);
  const [cooldown, startCooldown] = useCooldown();

  async function send() {
    setPending(true);
    const { error } = await authClient.requestPasswordReset({ email, redirectTo: "/reset-password" });
    setPending(false);
    if (error) return void toast.error(authErrorMessage(error));
    startCooldown();
    toast.success("비밀번호 설정 메일을 보냈어요");
  }

  return (
    <div className="flex flex-col gap-3">
      <p className="text-sub break-keep text-muted-foreground">
        소셜 계정으로 가입해 아직 비밀번호가 없어요. 메일로 받은 링크에서 비밀번호를 만들면 이메일로도 로그인할 수 있어요.
      </p>
      <Button type="button" variant="outline" size="lg" className="w-fit px-4" onClick={send} disabled={pending || cooldown > 0}>
        {pending && <Loader2 className="size-4 animate-spin" />}
        {cooldown > 0 ? `${cooldown}초 후 다시 보낼 수 있어요` : "비밀번호 설정 메일 받기"}
      </Button>
      {devMailNotice && <DevMailNotice />}
    </div>
  );
}

/** 이 기기를 포함한 모든 기기의 로그인을 끊는다. */
export function SignOutEverywhere() {
  const router = useRouter();
  const [pending, setPending] = useState(false);

  async function run() {
    setPending(true);
    const { error } = await authClient.revokeSessions();
    if (error) {
      setPending(false);
      return void toast.error(authErrorMessage(error));
    }
    // 세션은 이미 지워졌으니 남은 쿠키만 정리한다.
    await authClient.signOut().catch(() => undefined);
    toast.success("모든 기기에서 로그아웃했어요");
    router.push("/login");
    router.refresh();
  }

  return (
    <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between sm:gap-4">
      <p className="min-w-0 text-sub break-keep text-muted-foreground sm:flex-1">
        다른 사람이 내 계정을 쓰는 것 같다면 모든 기기에서 로그아웃한 뒤 비밀번호를 바꿔 주세요.
      </p>
      <AlertDialog>
        <AlertDialogTrigger asChild>
          <Button type="button" variant="outline" size="lg" className="w-fit shrink-0 px-4" disabled={pending}>
            {pending ? <Loader2 className="size-4 animate-spin" /> : <LogOut />}
            모든 기기에서 로그아웃
          </Button>
        </AlertDialogTrigger>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>모든 기기에서 로그아웃할까요?</AlertDialogTitle>
            <AlertDialogDescription>
              지금 쓰는 기기를 포함해 로그인된 모든 곳에서 로그아웃돼요. 다시 로그인해야 해요.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel className="h-11">취소</AlertDialogCancel>
            <AlertDialogAction className="h-11" onClick={run}>로그아웃</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
