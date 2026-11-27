"use client";

import { useState, type FormEvent, type ReactNode } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NICKNAME_MAX, PASSWORD_MAX, PASSWORD_MIN } from "@/components/me/limits";
import { trackEvent } from "@/lib/analytics/track";
import { authClient } from "@/lib/auth-client";
import { POINT_NAME, SIGNUP_BONUS } from "@/lib/config";
import { authErrorMessage } from "./auth-error";
import { SocialAuth } from "./social-auth";
import { ConsentList } from "./consent-list";
import { REQUIRED_CONSENTS, type SignupConsents, type SocialProviderAvailability } from "@/lib/social-auth-shared";
import { verificationPath, withNext } from "./safe-next";
import { VerifyEmailForm } from "./verify-email-form";

type Fields = { name: string; email: string; password: string; confirm: string; consents: SignupConsents };

function validate(f: Fields) {
  const errors: Partial<Record<keyof Fields, string>> = {};
  const name = f.name.trim();
  if (!name) errors.name = "닉네임을 입력해 주세요.";
  else if (name.length > NICKNAME_MAX) errors.name = `닉네임은 ${NICKNAME_MAX}자까지 쓸 수 있어요.`;
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(f.email.trim())) errors.email = "올바른 이메일을 입력해 주세요.";
  if (f.password.length < PASSWORD_MIN) errors.password = `비밀번호는 ${PASSWORD_MIN}자 이상이어야 해요.`;
  else if (f.password.length > PASSWORD_MAX) errors.password = "비밀번호가 너무 길어요.";
  if (f.confirm !== f.password) errors.confirm = "비밀번호가 서로 달라요.";
  if (REQUIRED_CONSENTS.some((k) => !f.consents[k])) errors.consents = "필수 항목에 모두 동의해야 가입할 수 있어요.";
  return errors;
}

export function SignupForm({
  next,
  providers,
  authOrigin,
  bonusAfterVerify,
}: {
  next: string;
  providers: SocialProviderAvailability;
  authOrigin?: string;
  /** 이메일 가입은 이메일을 인증한 뒤 가입 축하 드립을 준다 */
  bonusAfterVerify: boolean;
}) {
  const router = useRouter();
  const [fields, setFields] = useState<Fields>({
    name: "",
    email: "",
    password: "",
    confirm: "",
    consents: { age: false, terms: false, privacy: false, marketing: false, night: false },
  });
  const [submitted, setSubmitted] = useState(false);
  const [pending, setPending] = useState(false);
  const [verificationEmail, setVerificationEmail] = useState("");
  const errors = validate(fields);
  const shown = submitted ? errors : {};

  const set = <K extends keyof Fields>(key: K, value: Fields[K]) => setFields((f) => ({ ...f, [key]: value }));

  async function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setSubmitted(true);
    if (pending || Object.keys(errors).length > 0) return;
    setPending(true);
    // marketingConsent·nightConsent는 서버(auth.ts)에서 input: true로 연 추가 필드다.
    // 클라이언트 타입에는 추가 필드 추론 플러그인이 없어 변수로 넘긴다.
    const body = {
      name: fields.name.trim(),
      email: fields.email.trim(),
      password: fields.password,
      callbackURL: verificationPath(next),
      marketingConsent: fields.consents.marketing,
      nightConsent: fields.consents.marketing && fields.consents.night,
    };
    const { error } = await authClient.signUp.email(body);
    if (error) {
      toast.error(authErrorMessage(error));
      setPending(false);
      return;
    }
    trackEvent("sign_up", { method: "email" });
    if (bonusAfterVerify) {
      setVerificationEmail(body.email);
      setPending(false);
      return;
    }
    toast.success(`가입을 환영해요! 첫 선물로 ${SIGNUP_BONUS.toLocaleString()}${POINT_NAME}을 드렸어요.`);
    router.push(next);
    router.refresh();
  }

  if (verificationEmail) return <VerifyEmailForm next={next} email={verificationEmail} sent />;

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-1.5 text-center">
        <h1 className="text-xl font-bold">아른 시작하기</h1>
        <p className="text-sm text-muted-foreground">
          지금 가입하면{" "}
          <span className="font-semibold text-primary">
            {SIGNUP_BONUS.toLocaleString()}
            {POINT_NAME}
          </span>
          {bonusAfterVerify ? "을 드려요. 이메일로 가입하면 인증을 마친 뒤 받을 수 있어요." : "을 바로 드려요."}
        </p>
      </div>

      <SocialAuth mode="signup" next={next} providers={providers} authOrigin={authOrigin} />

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

        <ConsentList consents={fields.consents} onChange={(consents) => set("consents", consents)} error={shown.consents} />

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
