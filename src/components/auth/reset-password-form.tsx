"use client";

import { useState, type FormEvent, type ReactNode } from "react";
import Link from "next/link";
import { CircleCheck, Loader2, TriangleAlert } from "lucide-react";
import { toast } from "sonner";
import { PASSWORD_MAX, PASSWORD_MIN } from "@/components/me/limits";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { authClient } from "@/lib/auth-client";
import { authErrorMessage } from "./auth-error";
import { PasswordInput } from "./password-input";

/** 메일 링크로 들어온 토큰으로 새 비밀번호를 정한다. */
export function ResetPasswordForm({ token, linkError }: { token: string | null; linkError: string | null }) {
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [submitted, setSubmitted] = useState(false);
  const [pending, setPending] = useState(false);
  const [done, setDone] = useState(false);
  const [invalid, setInvalid] = useState(Boolean(linkError) || !token);

  const passwordError =
    password.length < PASSWORD_MIN
      ? `비밀번호는 ${PASSWORD_MIN}자 이상이어야 해요.`
      : password.length > PASSWORD_MAX
        ? "비밀번호가 너무 길어요."
        : null;
  const confirmError = confirm !== password ? "비밀번호가 서로 달라요." : null;

  async function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setSubmitted(true);
    if (pending || !token || passwordError || confirmError) return;
    setPending(true);
    const { error } = await authClient.resetPassword({ newPassword: password, token });
    setPending(false);
    if (error) {
      if (error.code === "INVALID_TOKEN" || error.code === "TOKEN_EXPIRED") setInvalid(true);
      toast.error(authErrorMessage(error));
      return;
    }
    setDone(true);
  }

  if (done) {
    return (
      <Notice
        icon={<CircleCheck className="size-5" />}
        tone="ok"
        title="비밀번호를 바꿨어요"
        body="보안을 위해 모든 기기에서 로그아웃했어요. 새 비밀번호로 다시 로그인해 주세요."
        action={
          <Button asChild className="bg-brand h-11 w-full rounded-xl text-sm font-semibold text-white">
            <Link href="/login">로그인하기</Link>
          </Button>
        }
      />
    );
  }

  if (invalid) {
    return (
      <Notice
        icon={<TriangleAlert className="size-5" />}
        tone="warn"
        title="링크를 사용할 수 없어요"
        body={
          linkError === "INVALID_TOKEN" || !linkError
            ? "링크가 올바르지 않거나, 유효 시간(1시간)이 지났거나, 이미 사용된 링크예요. 재설정 메일을 다시 받아 주세요."
            : authErrorMessage({ code: linkError })
        }
        action={
          <Button asChild className="bg-brand h-11 w-full rounded-xl text-sm font-semibold text-white">
            <Link href="/forgot-password">재설정 메일 다시 받기</Link>
          </Button>
        }
      />
    );
  }

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-1.5">
        <h1 className="text-2xl font-bold tracking-tight">새 비밀번호 설정</h1>
        <p className="text-sm text-muted-foreground">앞으로 로그인할 때 쓸 비밀번호를 입력해 주세요.</p>
      </div>
      <form onSubmit={onSubmit} className="flex flex-col gap-4" noValidate>
        <div className="flex flex-col gap-2">
          <Label htmlFor="reset-password">새 비밀번호</Label>
          <PasswordInput
            id="reset-password"
            autoComplete="new-password"
            placeholder={`${PASSWORD_MIN}자 이상`}
            maxLength={PASSWORD_MAX}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            aria-invalid={submitted && Boolean(passwordError)}
          />
          {submitted && passwordError && <p className="text-xs text-destructive">{passwordError}</p>}
        </div>
        <div className="flex flex-col gap-2">
          <Label htmlFor="reset-confirm">새 비밀번호 확인</Label>
          <PasswordInput
            id="reset-confirm"
            autoComplete="new-password"
            placeholder="한 번 더 입력"
            maxLength={PASSWORD_MAX}
            value={confirm}
            onChange={(e) => setConfirm(e.target.value)}
            aria-invalid={submitted && Boolean(confirmError)}
          />
          {submitted && confirmError && <p className="text-xs text-destructive">{confirmError}</p>}
        </div>
        <Button type="submit" disabled={pending} className="bg-brand mt-1 h-11 rounded-xl text-sm font-semibold text-white">
          {pending && <Loader2 className="size-4 animate-spin" />}
          비밀번호 변경
        </Button>
      </form>
    </div>
  );
}

function Notice({
  icon,
  tone,
  title,
  body,
  action,
}: {
  icon: ReactNode;
  tone: "ok" | "warn";
  title: string;
  body: string;
  action: ReactNode;
}) {
  return (
    <div className="flex flex-col items-center gap-4 text-center">
      <span
        className={
          tone === "ok"
            ? "flex size-12 items-center justify-center rounded-full bg-emerald-500/15 text-emerald-400"
            : "flex size-12 items-center justify-center rounded-full bg-amber-500/15 text-amber-400"
        }
      >
        {icon}
      </span>
      <div className="flex flex-col gap-1.5">
        <h1 className="text-xl font-bold">{title}</h1>
        <p className="text-sm leading-relaxed text-muted-foreground">{body}</p>
      </div>
      {action}
    </div>
  );
}
