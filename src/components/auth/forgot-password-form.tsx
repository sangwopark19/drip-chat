"use client";

import { useEffect, useState, type FormEvent } from "react";
import Link from "next/link";
import { ChevronLeft, Loader2, MailCheck, Terminal } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { authClient } from "@/lib/auth-client";
import { authErrorMessage } from "./auth-error";

const RESEND_SECONDS = 60;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** 비밀번호 재설정 메일 요청. 가입 여부는 드러내지 않는다. */
export function ForgotPasswordForm({ devMailNotice }: { devMailNotice: boolean }) {
  const [email, setEmail] = useState("");
  const [sentTo, setSentTo] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [cooldown, setCooldown] = useState(0);

  useEffect(() => {
    if (cooldown <= 0) return;
    const timer = setTimeout(() => setCooldown((c) => c - 1), 1000);
    return () => clearTimeout(timer);
  }, [cooldown]);

  async function send(target: string) {
    setPending(true);
    const { error } = await authClient.requestPasswordReset({ email: target, redirectTo: "/reset-password" });
    setPending(false);
    if (error) {
      toast.error(authErrorMessage(error));
      return;
    }
    setSentTo(target);
    setCooldown(RESEND_SECONDS);
  }

  function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const target = email.trim();
    if (!EMAIL_RE.test(target)) {
      toast.error("올바른 이메일을 입력해 주세요.");
      return;
    }
    if (!pending) void send(target);
  }

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-1.5">
        <h1 className="text-2xl font-bold tracking-tight">비밀번호 찾기</h1>
        <p className="text-sm text-muted-foreground">가입한 이메일로 비밀번호를 다시 설정할 수 있는 링크를 보내 드려요.</p>
      </div>

      {sentTo ? (
        <div className="flex flex-col items-center gap-3 rounded-xl border bg-muted/40 p-4 text-center">
          <span className="flex size-11 items-center justify-center rounded-full bg-primary/12 text-primary">
            <MailCheck className="size-5" />
          </span>
          <div className="flex flex-col gap-1">
            <p className="break-all text-sm font-semibold">{sentTo}</p>
            <p className="text-xs leading-relaxed text-muted-foreground">
              가입된 이메일이라면 재설정 링크가 도착해요. 링크는 1시간 동안만 쓸 수 있어요. 메일이 보이지 않으면 스팸함도 확인해
              주세요.
            </p>
          </div>
          <Button
            type="button"
            variant="outline"
            className="h-9 rounded-xl"
            disabled={pending || cooldown > 0}
            onClick={() => void send(sentTo)}
          >
            {pending && <Loader2 className="size-4 animate-spin" />}
            {cooldown > 0 ? `${cooldown}초 후 다시 보낼 수 있어요` : "메일 다시 보내기"}
          </Button>
          <button type="button" onClick={() => setSentTo(null)} className="text-xs text-muted-foreground hover:underline">
            다른 이메일 입력하기
          </button>
        </div>
      ) : (
        <form onSubmit={onSubmit} className="flex flex-col gap-4" noValidate>
          <div className="flex flex-col gap-2">
            <Label htmlFor="forgot-email">이메일</Label>
            <Input
              id="forgot-email"
              type="email"
              autoComplete="email"
              inputMode="email"
              placeholder="you@example.com"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="h-11 rounded-xl px-3.5"
            />
            <p className="text-xs leading-relaxed text-muted-foreground">
              Google로 가입한 계정도 이 링크로 이메일 로그인용 비밀번호를 만들 수 있어요.
            </p>
          </div>
          <Button type="submit" disabled={pending} className="bg-brand h-11 rounded-xl text-sm font-semibold text-white">
            {pending && <Loader2 className="size-4 animate-spin" />}
            재설정 링크 받기
          </Button>
        </form>
      )}

      {devMailNotice && (
        <p className="flex items-start gap-2 rounded-xl border border-amber-500/30 bg-amber-500/10 p-3 text-xs leading-relaxed text-amber-200">
          <Terminal className="mt-px size-3.5 shrink-0" />
          <span>
            개발 모드: 메일 발송(RESEND_API_KEY)이 꺼져 있어요. 재설정 링크는 메일 대신 개발 서버 로그에 <code>[mail]</code>로
            찍혀요.
          </span>
        </p>
      )}

      <Link
        href="/login"
        className="flex items-center justify-center gap-0.5 text-sm text-muted-foreground hover:text-foreground"
      >
        <ChevronLeft className="size-4" /> 로그인으로 돌아가기
      </Link>
    </div>
  );
}
