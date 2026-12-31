"use client";

import { useState, type FormEvent, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NICKNAME_MAX, PASSWORD_MAX, PASSWORD_MIN } from "@/components/me/limits";
import { reportAdConversion } from "@/lib/ads/pixels";
import { trackEvent } from "@/lib/analytics/track";
import { authClient } from "@/lib/auth-client";
import { EMPTY_CONSENTS } from "@/lib/social-auth-shared";
import { AUTH_TIMEOUT_MS, NETWORK_ERROR, authErrorMessage } from "./auth-error";
import { ConsentList, focusMissingConsent } from "./consent-list";
import { PasswordInput } from "./password-input";
import { rememberWelcome } from "./welcome";
import { validateSignup, type SignupFields } from "./signup-fields";

/** bonus: 지금 가입하면 받는 크라운. 가입 뒤 처음 열린 화면에서 알린다 */
export function SignupForm({ next, bonus }: { next: string; bonus: number }) {
  const router = useRouter();
  const [fields, setFields] = useState<SignupFields>({ name: "", email: "", password: "", consents: EMPTY_CONSENTS });
  const [submitted, setSubmitted] = useState(false);
  const [touched, setTouched] = useState<Partial<Record<keyof SignupFields, boolean>>>({});
  const [pending, setPending] = useState(false);
  const [failure, setFailure] = useState("");
  const errors = validateSignup(fields);
  const shown = (key: keyof SignupFields) => submitted || touched[key] ? errors[key] : undefined;

  function field(key: "name" | "email" | "password") {
    return {
      id: `signup-${key}`,
      value: fields[key],
      required: true,
      "aria-invalid": Boolean(shown(key)),
      "aria-describedby": shown(key) ? `signup-${key}-error` : undefined,
      onBlur: () => setTouched((previous) => ({ ...previous, [key]: true })),
      onChange: (e: React.ChangeEvent<HTMLInputElement>) => {
        setFailure("");
        setFields({ ...fields, [key]: e.target.value });
      },
    };
  }

  async function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (pending) return;
    setSubmitted(true);
    setFailure("");
    const first = Object.keys(errors)[0];
    if (first) {
      if (first === "consents") focusMissingConsent(e.currentTarget);
      else e.currentTarget.querySelector<HTMLInputElement>(`#signup-${first}`)?.focus();
      return;
    }

    setPending(true);
    const body = {
      name: fields.name.trim(),
      email: fields.email.trim(),
      password: fields.password,
      marketingConsent: fields.consents.marketing,
      nightConsent: fields.consents.marketing && fields.consents.night,
    };
    trackEvent("auth_email_attempt");
    const result = await authClient.signUp.email(body, { timeout: AUTH_TIMEOUT_MS }).catch(() => null);
    if (!result?.data?.user) {
      trackEvent("auth_email_error");
      setFailure(result?.error ? authErrorMessage(result.error) : NETWORK_ERROR);
      setPending(false);
      return;
    }
    trackEvent("sign_up", { method: "email" });
    reportAdConversion("sign_up");
    rememberWelcome(bonus);
    if (next.startsWith("/api/")) return window.location.assign(next);
    router.replace(next);
    router.refresh();
  }

  return (
    <form onSubmit={onSubmit} className="flex flex-col gap-3" noValidate aria-busy={pending}>
      <Field id="signup-name" label="닉네임" error={shown("name")} hint={`${fields.name.trim().length}/${NICKNAME_MAX}`}>
        <Input
          {...field("name")}
          autoComplete="nickname"
          placeholder="대화에서 불릴 이름"
          maxLength={NICKNAME_MAX}
          className="h-11 rounded-xl px-3.5"
        />
      </Field>
      <Field id="signup-email" label="이메일" error={shown("email")}>
        <Input
          {...field("email")}
          type="email"
          autoComplete="email"
          autoCapitalize="none"
          spellCheck={false}
          inputMode="email"
          placeholder="you@example.com"
          className="h-11 rounded-xl px-3.5"
        />
      </Field>
      <Field id="signup-password" label="비밀번호" error={shown("password")}>
        <PasswordInput
          {...field("password")}
          autoComplete="new-password"
          placeholder={`${PASSWORD_MIN}자 이상`}
          minLength={PASSWORD_MIN}
          maxLength={PASSWORD_MAX}
        />
      </Field>
      <ConsentList
        consents={fields.consents}
        onChange={(consents) => setFields({ ...fields, consents })}
        error={shown("consents")}
        disabled={pending}
      />
      {failure && <p role="alert" data-track-mask className="break-keep text-sm text-destructive">{failure}</p>}
      <Button type="submit" size="cta" disabled={pending}>
        {pending && <Loader2 className="size-4 animate-spin" />}
        {pending ? "가입하는 중…" : "가입하기"}
      </Button>
    </form>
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
    <div className="flex flex-col gap-1.5">
      <div className="flex items-center justify-between">
        <Label htmlFor={id}>{label}</Label>
        {hint && <span className="text-xs tabular-nums text-muted-foreground">{hint}</span>}
      </div>
      {children}
      {error && <p id={`${id}-error`} role="alert" className="text-xs text-destructive">{error}</p>}
    </div>
  );
}
