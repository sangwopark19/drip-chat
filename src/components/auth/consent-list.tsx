"use client";

import { useId } from "react";
import { ChevronRight } from "lucide-react";
import { Checkbox } from "@/components/ui/checkbox";
import type { SignupConsents } from "@/lib/social-auth-shared";
import { cn } from "@/lib/utils";

const CONSENT_ITEMS: { key: keyof SignupConsents; label: string; required: boolean; href?: string }[] = [
  { key: "age", label: "만 14세 이상입니다", required: true, href: "/policy/youth" },
  { key: "terms", label: "이용약관 동의", required: true, href: "/policy/terms" },
  { key: "privacy", label: "개인정보 수집·이용 동의", required: true, href: "/policy/privacy" },
  { key: "marketing", label: "이벤트·혜택 정보 수신 동의", required: false, href: "/policy/marketing" },
];


export function ConsentList({ consents, onChange, error }: { consents: SignupConsents; onChange: (next: SignupConsents) => void; error?: string }) {
  const prefix = useId();
  const allChecked = Object.values(consents).every(Boolean);
  const toggle = (key: keyof SignupConsents, value: boolean) => {
    const next = { ...consents, [key]: value };
    // 야간 수신은 마케팅 수신에 딸린 선택 항목이다.
    if (key === "marketing" && !value) next.night = false;
    onChange(next);
  };

  return (
    <div className="flex flex-col gap-1.5">
      <div className={cn("flex flex-col rounded-xl border bg-muted/40", error && "border-destructive/60")}>
        <label htmlFor={`${prefix}-all`} className="flex cursor-pointer items-center gap-2.5 border-b p-3 text-sm font-semibold">
          <Checkbox
            id={`${prefix}-all`}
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
              id={`${prefix}-${item.key}`}
              label={item.label}
              required={item.required}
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
      {error && <p role="alert" className="text-xs text-destructive">{error}</p>}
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
