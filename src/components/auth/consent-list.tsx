"use client";

import { useId } from "react";
import { ChevronRight } from "lucide-react";
import { Checkbox } from "@/components/ui/checkbox";
import { REQUIRED_CONSENTS, type SignupConsents } from "@/lib/social-auth-shared";
import { cn } from "@/lib/utils";
import { changeConsent } from "./signup-fields";

const CONSENT_ITEMS: { key: keyof SignupConsents; label: string; required: boolean; href?: string }[] = [
  { key: "age", label: "만 14세 이상입니다", required: true, href: "/policy/youth" },
  { key: "terms", label: "이용약관 동의", required: true, href: "/policy/terms" },
  { key: "privacy", label: "개인정보 수집·이용 동의", required: true, href: "/policy/privacy" },
  { key: "marketing", label: "이벤트·혜택 정보 수신 동의", required: false, href: "/policy/marketing" },
];

export function focusMissingConsent(form: HTMLFormElement) {
  form.querySelector<HTMLButtonElement>('[role="checkbox"][aria-required="true"][aria-checked="false"]')?.focus();
}

export function ConsentList({ consents, onChange, error, disabled }: {
  consents: SignupConsents;
  onChange: (next: SignupConsents) => void;
  error?: string;
  disabled: boolean;
}) {
  const prefix = useId();
  const requiredChecked = REQUIRED_CONSENTS.every((key) => consents[key]);
  const toggle = (key: keyof SignupConsents | "required", value: boolean) => onChange(changeConsent(consents, key, value));

  return (
    <fieldset disabled={disabled} className="flex min-w-0 flex-col gap-1.5" aria-describedby={error ? `${prefix}-error` : undefined}>
      <legend className="sr-only">가입 동의</legend>
      <div className={cn("flex flex-col rounded-xl border bg-muted/40", error && "border-destructive/60")}>
        <label htmlFor={`${prefix}-all`} className="flex cursor-pointer items-center gap-2.5 border-b p-3 text-sm font-semibold">
          <Checkbox
            id={`${prefix}-all`}
            checked={requiredChecked}
            onCheckedChange={(v) => toggle("required", v === true)}
          />
          필수 항목 모두 동의
        </label>
        <ul className="flex flex-col px-2 py-1">
          {CONSENT_ITEMS.map((item) => (
            <ConsentRow
              key={item.key}
              id={`${prefix}-${item.key}`}
              label={item.label}
              required={item.required}
              invalid={Boolean(error && item.required && !consents[item.key])}
              href={item.href}
              checked={consents[item.key]}
              onCheckedChange={(v) => toggle(item.key, v)}
            />
          ))}
          {consents.marketing && (
            <ConsentRow
              id={`${prefix}-night`}
              label="야간(오후 9시~오전 8시) 혜택 알림 수신 동의"
              required={false}
              indent
              checked={consents.night}
              onCheckedChange={(v) => toggle("night", v)}
            />
          )}
        </ul>
      </div>
      {error && <p id={`${prefix}-error`} role="alert" className="text-xs text-destructive">{error}</p>}
      <p className="break-keep text-xs leading-relaxed text-muted-foreground">
        AI 캐릭터의 답변은 창작물이며 사실과 다를 수 있어요. 선택 항목은 동의하지 않아도 가입할 수 있고, 설정에서 언제든 바꿀 수
        있어요.
      </p>
    </fieldset>
  );
}

function ConsentRow({
  id,
  label,
  required,
  invalid,
  href,
  indent,
  checked,
  onCheckedChange,
}: {
  id: string;
  label: string;
  required: boolean;
  invalid?: boolean;
  href?: string;
  indent?: boolean;
  checked: boolean;
  onCheckedChange: (value: boolean) => void;
}) {
  return (
    <li className={cn("flex items-center gap-2", indent && "pl-6")}>
      <label htmlFor={id} className="flex min-h-10 min-w-0 flex-1 cursor-pointer items-center gap-2.5 rounded-lg break-keep px-1 py-1.5 text-[13px]">
        <Checkbox id={id} aria-required={required} aria-invalid={invalid} checked={checked} onCheckedChange={(v) => onCheckedChange(v === true)} />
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
          rel="noopener noreferrer"
          className="flex min-h-10 min-w-10 shrink-0 items-center justify-center text-xs text-muted-foreground hover:text-foreground"
          aria-label={`${label} 전문 보기`}
        >
          보기
          <ChevronRight className="size-3" />
        </a>
      )}
    </li>
  );
}
