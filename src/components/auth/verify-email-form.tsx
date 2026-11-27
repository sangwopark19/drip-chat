"use client";

import Link from "next/link";
import { useState, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { authClient } from "@/lib/auth-client";
import { authErrorMessage } from "./auth-error";
import { verificationPath, withNext } from "./safe-next";

export function VerifyEmailForm({ email, next, sent = false, signedIn = false, errorCode, onReturnToLogin }: {
  email?: string;
  next: string;
  sent?: boolean;
  signedIn?: boolean;
  errorCode?: string;
  onReturnToLogin?: () => void;
}) {
  const [address, setAddress] = useState(email ?? "");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState(errorCode ? authErrorMessage({ code: errorCode }) : "");

  async function resend(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    try {
      const { error } = await authClient.sendVerificationEmail({ email: address.trim(), callbackURL: verificationPath(next) });
      setMessage(error ? authErrorMessage(error) : "메일을 요청했어요. 받은편지함과 스팸함을 확인해 주세요.");
    } catch {
      setMessage("인증 메일을 보내지 못했어요. 잠시 후 다시 시도해 주세요.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-col gap-2">
        <h1 className="text-xl font-bold">이메일을 인증해 주세요</h1>
        <p className="text-sm text-muted-foreground">
          {sent ? `${email} 주소로 인증 메일을 보냈어요. 메일 속 링크를 누르면 아른을 시작할 수 있어요.`
            : "가입한 이메일로 인증 링크를 받아 주세요. 링크를 누르면 아른을 이용할 수 있어요."}
        </p>
      </div>
      <form onSubmit={resend} className="flex flex-col gap-3">
        <Label htmlFor="verify-address">가입 이메일</Label>
        <Input id="verify-address" type="email" autoComplete="email" required value={address}
          readOnly={Boolean(email)} onChange={(event) => setAddress(event.target.value)} />
        <Button type="submit" disabled={busy}>{busy ? "발송 중…" : sent ? "인증 메일 다시 받기" : "인증 메일 받기"}</Button>
        {message && <p role="status" className="text-sm text-muted-foreground">{message}</p>}
      </form>
      {signedIn ? (
        <Button variant="ghost" onClick={async () => {
          const { error } = await authClient.signOut();
          if (error) return setMessage(authErrorMessage(error));
          window.location.assign(withNext("/login", next));
        }}>다른 계정으로 로그인</Button>
      ) : <Link href={withNext("/login", next)} className="text-center text-sm underline" onClick={(event) => {
        if (onReturnToLogin) {
          event.preventDefault();
          onReturnToLogin();
        }
      }}>로그인으로 돌아가기</Link>}
    </div>
  );
}
