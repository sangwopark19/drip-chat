"use client";

import { useState, type FormEvent, type ReactNode } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NICKNAME_MAX, PASSWORD_MAX, PASSWORD_MIN } from "@/components/me/limits";
import { authClient } from "@/lib/auth-client";
import { POINT_NAME, SIGNUP_BONUS } from "@/lib/config";
import { cn } from "@/lib/utils";
import { authErrorMessage } from "./auth-error";
import { AuthDivider, GoogleButton } from "./google-button";
import { withNext } from "./safe-next";

type Fields = { name: string; email: string; password: string; confirm: string; agreed: boolean };

function validate(f: Fields) {
  const errors: Partial<Record<keyof Fields, string>> = {};
  const name = f.name.trim();
  if (!name) errors.name = "닉네임을 입력해 주세요.";
  else if (name.length > NICKNAME_MAX) errors.name = `닉네임은 ${NICKNAME_MAX}자까지 쓸 수 있어요.`;
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(f.email.trim())) errors.email = "올바른 이메일을 입력해 주세요.";
  if (f.password.length < PASSWORD_MIN) errors.password = `비밀번호는 ${PASSWORD_MIN}자 이상이어야 해요.`;
  else if (f.password.length > PASSWORD_MAX) errors.password = "비밀번호가 너무 길어요.";
  if (f.confirm !== f.password) errors.confirm = "비밀번호가 서로 달라요.";
  if (!f.agreed) errors.agreed = "약관에 동의해야 가입할 수 있어요.";
  return errors;
}

export function SignupForm({ next, google }: { next: string; google: boolean }) {
  const router = useRouter();
  const [fields, setFields] = useState<Fields>({ name: "", email: "", password: "", confirm: "", agreed: false });
  const [submitted, setSubmitted] = useState(false);
  const [pending, setPending] = useState(false);
  const errors = validate(fields);
  const shown = submitted ? errors : {};

  const set = <K extends keyof Fields>(key: K, value: Fields[K]) => setFields((f) => ({ ...f, [key]: value }));

  async function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setSubmitted(true);
    if (pending || Object.keys(errors).length > 0) return;
    setPending(true);
    const { error } = await authClient.signUp.email({
      name: fields.name.trim(),
      email: fields.email.trim(),
      password: fields.password,
    });
    if (error) {
      toast.error(authErrorMessage(error));
      setPending(false);
      return;
    }
    toast.success(`가입을 환영해요! 첫 선물로 ${SIGNUP_BONUS.toLocaleString()}${POINT_NAME}을 드렸어요.`);
    router.push(next);
    router.refresh();
  }

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-1.5 text-center">
        <h1 className="text-xl font-bold">Drip Chat 시작하기</h1>
        <p className="text-sm text-muted-foreground">
          지금 가입하면 <span className="font-semibold text-primary">{SIGNUP_BONUS.toLocaleString()}{POINT_NAME}</span>을 바로 드려요.
        </p>
      </div>

      {google && (
        <>
          <GoogleButton next={next} label="Google로 가입하기" />
          <AuthDivider />
        </>
      )}

      <form onSubmit={onSubmit} className="flex flex-col gap-4" noValidate>
        <Field id="signup-name" label="닉네임" error={shown.name} hint={`${fields.name.trim().length}/${NICKNAME_MAX}`}>
          <Input
            id="signup-name"
            autoComplete="nickname"
            placeholder="대화에서 불릴 이름"
            maxLength={NICKNAME_MAX}
            value={fields.name}
            onChange={(e) => set("name", e.target.value)}
            aria-invalid={Boolean(shown.name)}
            className="h-11 rounded-xl px-3.5"
          />
        </Field>
        <Field id="signup-email" label="이메일" error={shown.email}>
          <Input
            id="signup-email"
            type="email"
            autoComplete="email"
            inputMode="email"
            placeholder="you@example.com"
            value={fields.email}
            onChange={(e) => set("email", e.target.value)}
            aria-invalid={Boolean(shown.email)}
            className="h-11 rounded-xl px-3.5"
          />
        </Field>
        <Field id="signup-password" label="비밀번호" error={shown.password}>
          <Input
            id="signup-password"
            type="password"
            autoComplete="new-password"
            placeholder={`${PASSWORD_MIN}자 이상`}
            maxLength={PASSWORD_MAX}
            value={fields.password}
            onChange={(e) => set("password", e.target.value)}
            aria-invalid={Boolean(shown.password)}
            className="h-11 rounded-xl px-3.5"
          />
        </Field>
        <Field id="signup-confirm" label="비밀번호 확인" error={shown.confirm}>
          <Input
            id="signup-confirm"
            type="password"
            autoComplete="new-password"
            placeholder="비밀번호를 한 번 더 입력"
            maxLength={PASSWORD_MAX}
            value={fields.confirm}
            onChange={(e) => set("confirm", e.target.value)}
            aria-invalid={Boolean(shown.confirm)}
            className="h-11 rounded-xl px-3.5"
          />
        </Field>

        <div className="flex flex-col gap-1.5">
          <label
            htmlFor="signup-agree"
            className={cn(
              "flex cursor-pointer items-start gap-2.5 rounded-xl border bg-muted/40 p-3 text-sm leading-relaxed",
              shown.agreed && "border-destructive/60",
            )}
          >
            <Checkbox
              id="signup-agree"
              checked={fields.agreed}
              onCheckedChange={(v) => set("agreed", v === true)}
              aria-invalid={Boolean(shown.agreed)}
              className="mt-0.5"
            />
            <span>
              <span className="font-medium">(필수) 이용약관 및 개인정보 처리방침에 동의합니다.</span>
              <span className="mt-0.5 block text-xs text-muted-foreground">
                AI 캐릭터의 답변은 창작물이며 사실과 다를 수 있다는 점을 이해합니다.
              </span>
            </span>
          </label>
          {shown.agreed && <p className="text-xs text-destructive">{shown.agreed}</p>}
        </div>

        <Button type="submit" disabled={pending} className="bg-brand mt-1 h-11 rounded-xl text-sm font-semibold text-white">
          {pending && <Loader2 className="size-4 animate-spin" />}
          가입하기
        </Button>
      </form>

      <p className="text-center text-sm text-muted-foreground">
        이미 계정이 있나요?{" "}
        <Link href={withNext("/login", next)} className="font-semibold text-primary hover:underline">
          로그인
        </Link>
      </p>
    </div>
  );
}

function Field({
  id,
  label,
  error,
  hint,
  children,
}: {
  id: string;
  label: string;
  error?: string;
  hint?: string;
  children: ReactNode;
}) {
  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-center justify-between">
        <Label htmlFor={id}>{label}</Label>
        {hint && <span className="text-xs tabular-nums text-muted-foreground">{hint}</span>}
      </div>
      {children}
      {error && <p className="text-xs text-destructive">{error}</p>}
    </div>
  );
}
