"use client";

import { useEffect, useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { trackEvent } from "@/lib/analytics/track";
import { authClient } from "@/lib/auth-client";
import { AUTH_TIMEOUT_MS, NETWORK_ERROR, authErrorMessage } from "./auth-error";
import { PasswordInput } from "./password-input";

export function LoginForm({ next }: { next: string }) {
  const router = useRouter();
  // 소셜 가입 동의도 /login을 사용하므로 로그인 폼 표시는 별도로 센다.
  useEffect(() => { trackEvent("auth_login_form"); }, []);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [failure, setFailure] = useState("");
  const [pending, setPending] = useState(false);

  async function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (pending) return;
    setPending(true);
    setFailure("");
    const result = await authClient.signIn.email({ email: email.trim(), password }, { timeout: AUTH_TIMEOUT_MS }).catch(() => null);
    if (!result?.data?.user) {
      setFailure(result?.error ? authErrorMessage(result.error) : NETWORK_ERROR);
      setPending(false);
      return;
    }
    trackEvent("login", { method: "email" });
    // 본인확인 결과 주소(/api/…)처럼 화면이 아닌 곳은 전체 이동으로 연다.
    if (next.startsWith("/api/")) return void window.location.assign(next);
    router.replace(next);
    router.refresh();
  }

  return (
    <form onSubmit={onSubmit} className="flex flex-col gap-4" aria-busy={pending} onChange={() => setFailure("")}>
      <div className="flex flex-col gap-2">
        <Label htmlFor="login-email">이메일</Label>
        <Input
          id="login-email"
          type="email"
          autoComplete="email"
          autoCapitalize="none"
          spellCheck={false}
          inputMode="email"
          placeholder="you@example.com"
          required
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          className="h-11 rounded-xl px-3.5"
        />
      </div>
      <div className="flex flex-col gap-2">
        <div className="flex items-center justify-between">
          <Label htmlFor="login-password">비밀번호</Label>
          <Link href="/forgot-password" className="text-xs text-muted-foreground hover:text-foreground hover:underline">
            비밀번호를 잊으셨나요?
          </Link>
        </div>
        <PasswordInput
          id="login-password"
          autoComplete="current-password"
          placeholder="비밀번호"
          required
          value={password}
          onChange={(e) => setPassword(e.target.value)}
        />
      </div>
      {failure && <p role="alert" data-track-mask className="break-keep text-sm text-destructive">{failure}</p>}
      <Button type="submit" disabled={pending} className="bg-brand mt-1 h-11 rounded-xl text-sm font-semibold text-white">
        {pending && <Loader2 className="size-4 animate-spin" />}
        {pending ? "로그인하는 중…" : "로그인"}
      </Button>
    </form>
  );
}
