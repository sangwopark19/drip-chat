"use client";

import { useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Eye, EyeOff, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { trackEvent } from "@/lib/analytics/track";
import { authClient } from "@/lib/auth-client";
import { authErrorMessage } from "./auth-error";
import type { SocialProviderAvailability } from "@/lib/social-auth-shared";
import { SocialAuth } from "./social-auth";
import { verificationPath, withNext } from "./safe-next";
import { VerifyEmailForm } from "./verify-email-form";

export function LoginForm({ next, providers, authOrigin }: { next: string; providers: SocialProviderAvailability; authOrigin?: string }) {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [pending, setPending] = useState(false);
  const [verificationEmail, setVerificationEmail] = useState("");

  async function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (pending) return;
    setPending(true);
    const { error } = await authClient.signIn.email({ email: email.trim(), password, callbackURL: verificationPath(next) });
    if (error) {
      if (error.code === "EMAIL_NOT_VERIFIED") {
        setVerificationEmail(email.trim());
        setPending(false);
        return;
      }
      toast.error(authErrorMessage(error));
      setPending(false);
      return;
    }
    trackEvent("login", { method: "email" });
    // 본인확인 결과 주소(/api/…)처럼 화면이 아닌 곳은 전체 이동으로 연다.
    if (next.startsWith("/api/")) return void window.location.assign(next);
    router.push(next);
    router.refresh();
  }

  if (verificationEmail) return <VerifyEmailForm next={next} email={verificationEmail} sent onReturnToLogin={() => {
    setVerificationEmail("");
    setPassword("");
  }} />;

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-1.5 text-center">
        <h1 className="text-xl font-bold">다시 만나서 반가워요</h1>
        <p className="text-sm text-muted-foreground">로그인하고 이어서 대화를 나눠 보세요.</p>
      </div>

      <SocialAuth mode="login" next={next} providers={providers} authOrigin={authOrigin} />

      <form onSubmit={onSubmit} className="flex flex-col gap-4">
        <div className="flex flex-col gap-2">
          <Label htmlFor="login-email">이메일</Label>
          <Input
            id="login-email"
            type="email"
            autoComplete="email"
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
          <div className="relative">
            <Input
              id="login-password"
              type={showPassword ? "text" : "password"}
              autoComplete="current-password"
              placeholder="비밀번호"
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="h-11 rounded-xl pl-3.5 pr-11"
            />
            <button
              type="button"
              onClick={() => setShowPassword((v) => !v)}
              className="absolute right-1.5 top-1/2 flex size-8 -translate-y-1/2 items-center justify-center rounded-lg text-muted-foreground hover:text-foreground"
              aria-label={showPassword ? "비밀번호 숨기기" : "비밀번호 보기"}
            >
              {showPassword ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
            </button>
          </div>
        </div>
        <Button type="submit" disabled={pending} className="bg-brand mt-1 h-11 rounded-xl text-sm font-semibold text-white">
          {pending && <Loader2 className="size-4 animate-spin" />}
          로그인
        </Button>
      </form>

      <p className="text-center text-sm text-muted-foreground">
        아직 계정이 없나요?{" "}
        <Link href={withNext("/signup", next)} className="font-semibold text-primary hover:underline">
          회원가입
        </Link>
      </p>
    </div>
  );
}
