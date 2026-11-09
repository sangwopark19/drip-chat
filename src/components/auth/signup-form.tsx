"use client";

import { useState, type FormEvent, type ReactNode } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ChevronRight, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NICKNAME_MAX, PASSWORD_MAX, PASSWORD_MIN } from "@/components/me/limits";
import { trackEvent } from "@/lib/analytics/track";
import { authClient } from "@/lib/auth-client";
import { POINT_NAME, SIGNUP_BONUS } from "@/lib/config";
import { cn } from "@/lib/utils";
import { authErrorMessage } from "./auth-error";
import { AuthDivider, GoogleButton } from "./google-button";
import { withNext } from "./safe-next";

type Consents = { age: boolean; terms: boolean; privacy: boolean; marketing: boolean; night: boolean };
type Fields = { name: string; email: string; password: string; confirm: string; consents: Consents };

const REQUIRED_CONSENTS = ["age", "terms", "privacy"] as const;

const CONSENT_ITEMS: { key: keyof Consents; label: string; required: boolean; href?: string }[] = [
  { key: "age", label: "만 14세 이상입니다", required: true, href: "/policy/youth" },
  { key: "terms", label: "이용약관 동의", required: true, href: "/policy/terms" },
  { key: "privacy", label: "개인정보 수집·이용 동의", required: true, href: "/policy/privacy" },
  { key: "marketing", label: "이벤트·혜택 정보 수신 동의", required: false, href: "/policy/marketing" },
];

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
  google,
  bonusAfterVerify,
}: {
  next: string;
  google: boolean;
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
    toast.success(
      bonusAfterVerify
        ? `가입을 환영해요! 메일로 보낸 인증 링크를 누르면 ${SIGNUP_BONUS.toLocaleString()}${POINT_NAME}을 드려요.`
        : `가입을 환영해요! 첫 선물로 ${SIGNUP_BONUS.toLocaleString()}${POINT_NAME}을 드렸어요.`,
    );
    router.push(next);
    router.refresh();
  }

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

      {google && (
        <>
          <div className="flex flex-col gap-2">
            <GoogleButton next={next} label="Google로 가입하기" />
            <p className="text-center text-[11px] leading-relaxed text-muted-foreground">
              Google로 가입하면 만 14세 이상이며{" "}
              <a href="/policy/terms" target="_blank" rel="noopener" className="underline underline-offset-2">
                이용약관
              </a>
              과{" "}
              <a href="/policy/privacy" target="_blank" rel="noopener" className="underline underline-offset-2">
                개인정보 수집·이용
              </a>
              에 동의한 것으로 봐요.
            </p>
          </div>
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

function ConsentList({ consents, onChange, error }: { consents: Consents; onChange: (next: Consents) => void; error?: string }) {
  const allChecked = Object.values(consents).every(Boolean);
  const toggle = (key: keyof Consents, value: boolean) => {
    const next = { ...consents, [key]: value };
    // 야간 수신은 마케팅 수신에 딸린 선택 항목이다.
    if (key === "marketing" && !value) next.night = false;
    onChange(next);
  };

  return (
    <div className="flex flex-col gap-1.5">
      <div className={cn("flex flex-col rounded-xl border bg-muted/40", error && "border-destructive/60")}>
        <label htmlFor="consent-all" className="flex cursor-pointer items-center gap-2.5 border-b p-3 text-sm font-semibold">
          <Checkbox
            id="consent-all"
            checked={allChecked}
            onCheckedChange={(v) => {
              const on = v === true;
              onChange({ age: on, terms: on, privacy: on, marketing: on, night: on });
            }}
          />
          전체 동의
          <span className="ml-auto text-[11px] font-normal text-muted-foreground">선택 항목 포함</span>
        </label>
        <ul className="flex flex-col gap-0.5 p-2">
          {CONSENT_ITEMS.map((item) => (
            <ConsentRow
              key={item.key}
              id={`consent-${item.key}`}
              label={item.label}
              required={item.required}
              href={item.href}
              checked={consents[item.key]}
              onCheckedChange={(v) => toggle(item.key, v)}
            />
          ))}
          {consents.marketing && (
            <ConsentRow
              id="consent-night"
              label="야간(오후 9시~오전 8시) 혜택 알림 수신 동의"
              required={false}
              indent
              checked={consents.night}
              onCheckedChange={(v) => toggle("night", v)}
            />
          )}
        </ul>
      </div>
      {error && <p className="text-xs text-destructive">{error}</p>}
      <p className="text-[11px] leading-relaxed text-muted-foreground">
        AI 캐릭터의 답변은 창작물이며 사실과 다를 수 있어요. 선택 항목은 동의하지 않아도 가입할 수 있고, 설정에서 언제든 바꿀 수
        있어요.
      </p>
    </div>
  );
}

function ConsentRow({
  id,
  label,
  required,
  href,
  indent,
  checked,
  onCheckedChange,
}: {
  id: string;
  label: string;
  required: boolean;
  href?: string;
  indent?: boolean;
  checked: boolean;
  onCheckedChange: (value: boolean) => void;
}) {
  return (
    <li className={cn("flex items-center gap-2", indent && "pl-6")}>
      <label htmlFor={id} className="flex min-w-0 flex-1 cursor-pointer items-center gap-2.5 rounded-lg px-1 py-1.5 text-[13px]">
        <Checkbox id={id} checked={checked} onCheckedChange={(v) => onCheckedChange(v === true)} />
        <span className="min-w-0">
          <span className={cn("mr-1 font-medium", required ? "text-primary" : "text-muted-foreground")}>
            [{required ? "필수" : "선택"}]
          </span>
          {label}
        </span>
      </label>
      {href && (
        <a
          href={href}
          target="_blank"
          rel="noopener"
          className="flex shrink-0 items-center text-[11px] text-muted-foreground hover:text-foreground"
          aria-label={`${label} 전문 보기`}
        >
          보기
          <ChevronRight className="size-3" />
        </a>
      )}
    </li>
  );
}
